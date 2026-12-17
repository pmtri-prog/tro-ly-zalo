import AVFoundation
import AppKit
import Carbon
import CoreMedia
import ScreenCaptureKit

/// Ghi âm cuộc gọi 2 chiều trên macOS 13+:
///   • Mic (Trí): AVAudioEngine → mic.caf
///   • Loa hệ thống (Khách — Zalo, Chrome, Meet, Lark…): ScreenCaptureKit SCStream → sys.caf
/// Tách 2 file riêng để Whisper gỡ băng từng người, không lẫn Trí với Khách.
final class CallRecorder: NSObject, SCStreamOutput, SCStreamDelegate {
  struct Hint {
    var customerHint: String = ""
    var accountId: Int?
    var threadId: String = ""
  }

  struct Output {
    let micPath: String?
    let sysPath: String?
    let durationSec: Int
    let hint: Hint
    let hadSystemAudio: Bool
  }

  private(set) var isRecording = false
  private(set) var elapsedSec = 0
  private var startTime: Date?
  private var hint = Hint()

  private var audioEngine: AVAudioEngine?
  private var micFile: AVAudioFile?
  private var micURL: URL?

  private var scStream: SCStream?
  private var sysFile: AVAudioFile?
  private var sysURL: URL?
  private let audioQueue = DispatchQueue(label: "vn.personal.tro-ly.sys-audio")
  private let micQueue = DispatchQueue(label: "vn.personal.tro-ly.mic-audio")
  private var sysFramesWritten: Int64 = 0
  private var micFramesWritten: Int64 = 0

  private var tickTimer: Timer?
  var onTick: ((Bool, Int) -> Void)?
  var onWarning: ((String, String, URL?) -> Void)?

  func start(hint: Hint, completion: @escaping (Result<Void, Error>) -> Void) {
    guard !isRecording else {
      completion(.success(()))
      return
    }
    self.hint = hint
    self.sysFramesWritten = 0
    self.micFramesWritten = 0

    AVCaptureDevice.requestAccess(for: .audio) { [weak self] granted in
      DispatchQueue.main.async {
        guard let self else { return }
        if !granted {
          let err = NSError(
            domain: "CallRecorder", code: 1,
            userInfo: [NSLocalizedDescriptionKey: "Chưa cấp quyền Micro cho Trợ lý. Mở Cài đặt hệ thống → Quyền riêng tư & Bảo mật → Micrô để bật."])
          completion(.failure(err))
          return
        }
        self.beginCapture(completion: completion)
      }
    }
  }

  private func beginCapture(completion: @escaping (Result<Void, Error>) -> Void) {
    let baseDir = FileManager.default.homeDirectoryForCurrentUser
      .appendingPathComponent("zalo-ca-nhan/data/calls", isDirectory: true)
    let stamp = Int(Date().timeIntervalSince1970)
    let recDir = baseDir.appendingPathComponent("rec-\(stamp)", isDirectory: true)
    do {
      try FileManager.default.createDirectory(at: recDir, withIntermediateDirectories: true)
    } catch {
      completion(.failure(error))
      return
    }

    let micFileURL = recDir.appendingPathComponent("mic.caf")
    let sysFileURL = recDir.appendingPathComponent("sys.caf")
    self.micURL = micFileURL
    self.sysURL = sysFileURL

    // 1. Bắt đầu thu Mic (Trí) bằng AVAudioEngine.
    do {
      let engine = AVAudioEngine()
      let input = engine.inputNode
      let fmt = input.outputFormat(forBus: 0)
      guard fmt.sampleRate > 0 && fmt.channelCount > 0 else {
        throw NSError(domain: "CallRecorder", code: 2, userInfo: [NSLocalizedDescriptionKey: "Không tìm thấy micro hoạt động."])
      }
      let file = try AVAudioFile(forWriting: micFileURL, settings: fmt.settings)
      self.micFile = file
      input.installTap(onBus: 0, bufferSize: 4096, format: fmt) { [weak self] buf, _ in
        guard let self else { return }
        self.micQueue.async {
          guard let f = self.micFile else { return }
          try? f.write(from: buf)
          self.micFramesWritten += Int64(buf.frameLength)
        }
      }
      engine.prepare()
      try engine.start()
      self.audioEngine = engine
    } catch {
      completion(.failure(error))
      return
    }

    self.isRecording = true
    self.startTime = Date()
    self.elapsedSec = 0
    self.onTick?(true, 0)
    self.tickTimer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: true) { [weak self] _ in
      guard let self, let start = self.startTime else { return }
      self.elapsedSec = Int(Date().timeIntervalSince(start))
      self.onTick?(true, self.elapsedSec)
    }

    // 2. Bắt đầu thu loa hệ thống (Khách) bằng ScreenCaptureKit (macOS 13+).
    // Nếu chưa cấp quyền Ghi màn hình, vẫn tiếp tục thu Mic và báo nhắc cấp quyền 1 lần.
    if #available(macOS 13.0, *) {
      startSystemAudioCapture()
    }
    completion(.success(()))
  }

  @available(macOS 13.0, *)
  private func startSystemAudioCapture() {
    SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: false) { [weak self] content, error in
      guard let self else { return }
      if let error {
        DispatchQueue.main.async {
          let prefs = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture")
          self.onWarning?(
            "Chưa có quyền thu tiếng loa (giọng khách)",
            "Đang chỉ thu được giọng micro của bạn.\n\nĐể thu cả tiếng khách trên Zalo/Chrome, bật \"Trợ lý\" trong Cài đặt hệ thống → Quyền riêng tư & Bảo mật → Ghi màn hình (Screen Recording) rồi mở lại app.\n\n(\(error.localizedDescription))",
            prefs)
        }
        return
      }
      guard let content, let display = content.displays.first else { return }
      let selfBundle = Bundle.main.bundleIdentifier
      let excluded = content.applications.filter { $0.bundleIdentifier == selfBundle }
      let filter = SCContentFilter(display: display, excludingApplications: excluded, exceptingWindows: [])

      let cfg = SCStreamConfiguration()
      cfg.capturesAudio = true
      cfg.excludesCurrentProcessAudio = true
      cfg.sampleRate = 48000
      cfg.channelCount = 1
      // macOS 13 đòi luồng video tối thiểu cùng luồng audio: đặt 2x2px @ 1fps để tốn gần như 0% CPU.
      cfg.width = 2
      cfg.height = 2
      cfg.minimumFrameInterval = CMTime(value: 1, timescale: 1)

      let stream = SCStream(filter: filter, configuration: cfg, delegate: self)
      do {
        try stream.addStreamOutput(self, type: .audio, sampleHandlerQueue: self.audioQueue)
        try stream.addStreamOutput(self, type: .screen, sampleHandlerQueue: self.audioQueue)
        stream.startCapture { err in
          if let err {
            DispatchQueue.main.async {
              let prefs = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture")
              self.onWarning?(
                "Không bắt đầu thu loa hệ thống được",
                "Đang chỉ thu được giọng micro. Kiểm tra quyền Ghi màn hình cho \"Trợ lý\".\n(\(err.localizedDescription))",
                prefs)
            }
          }
        }
        self.scStream = stream
      } catch {
        // Giữ nguyên mic capture
      }
    }
  }

  @available(macOS 13.0, *)
  func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of type: SCStreamOutputType) {
    guard type == .audio else { return }
    guard CMSampleBufferDataIsReady(sampleBuffer) else { return }
    let numSamples = CMSampleBufferGetNumSamples(sampleBuffer)
    guard numSamples > 0 else { return }
    guard let fmtDesc = CMSampleBufferGetFormatDescription(sampleBuffer),
          let asbdPtr = CMAudioFormatDescriptionGetStreamBasicDescription(fmtDesc)
    else { return }

    var asbd = asbdPtr.pointee
    guard let audioFmt = AVAudioFormat(streamDescription: &asbd) else { return }

    if sysFile == nil, let url = sysURL {
      sysFile = try? AVAudioFile(
        forWriting: url,
        settings: audioFmt.settings,
        commonFormat: audioFmt.commonFormat,
        interleaved: audioFmt.isInterleaved)
    }
    guard let sysFile else { return }

    guard let pcm = AVAudioPCMBuffer(pcmFormat: audioFmt, frameCapacity: AVAudioFrameCount(numSamples)) else { return }
    pcm.frameLength = AVAudioFrameCount(numSamples)
    let status = CMSampleBufferCopyPCMDataIntoAudioBufferList(
      sampleBuffer,
      at: 0,
      frameCount: Int32(numSamples),
      into: pcm.mutableAudioBufferList)
    if status == noErr {
      try? sysFile.write(from: pcm)
      sysFramesWritten += Int64(numSamples)
    }
  }

  func stop(completion: @escaping (Output) -> Void) {
    guard isRecording else { return }
    isRecording = false
    tickTimer?.invalidate()
    tickTimer = nil
    let dur = max(1, startTime.map { Int(Date().timeIntervalSince($0)) } ?? elapsedSec)
    onTick?(false, 0)

    // Dừng Mic
    if let engine = audioEngine {
      engine.inputNode.removeTap(onBus: 0)
      engine.stop()
      audioEngine = nil
    }

    let finalize: () -> Void = { [weak self] in
      guard let self else { return }
      self.micQueue.sync {
        self.micFile = nil
      }
      self.audioQueue.sync {
        self.sysFile = nil
      }
      let micOk = self.micFramesWritten > 0 ? self.micURL?.path : nil
      let sysOk = self.sysFramesWritten > 0 ? self.sysURL?.path : nil
      let out = Output(
        micPath: micOk,
        sysPath: sysOk,
        durationSec: dur,
        hint: self.hint,
        hadSystemAudio: sysOk != nil)
      self.micURL = nil
      self.sysURL = nil
      DispatchQueue.main.async {
        completion(out)
      }
    }

    if let stream = scStream {
      scStream = nil
      stream.stopCapture { _ in
        finalize()
      }
    } else {
      finalize()
    }
  }
}

/// Phím tắt toàn hệ thống ⌥⌘R (Option + Command + R) để bật/tắt ghi cuộc gọi từ bất kỳ cửa sổ nào (Zalo, Chrome…).
final class GlobalHotKey {
  private var ref: EventHotKeyRef?
  private var handlerRef: EventHandlerRef?
  private var callback: (() -> Void)?

  func register(callback: @escaping () -> Void) {
    self.callback = callback
    var eventType = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
    let selfPtr = Unmanaged.passUnretained(self).toOpaque()
    InstallEventHandler(
      GetApplicationEventTarget(),
      { _, _, userData in
        guard let userData else { return noErr }
        let hk = Unmanaged<GlobalHotKey>.fromOpaque(userData).takeUnretainedValue()
        DispatchQueue.main.async { hk.callback?() }
        return noErr
      },
      1, &eventType, selfPtr, &handlerRef)

    let hotKeyID = EventHotKeyID(signature: 0x54524C59, id: 1) // 'TRLY'
    // kVK_ANSI_R = 15, cmdKey + optionKey
    RegisterEventHotKey(UInt32(kVK_ANSI_R), UInt32(cmdKey | optionKey), hotKeyID, GetApplicationEventTarget(), 0, &ref)
  }

  deinit {
    if let ref { UnregisterEventHotKey(ref) }
    if let handlerRef { RemoveEventHandler(handlerRef) }
  }
}
