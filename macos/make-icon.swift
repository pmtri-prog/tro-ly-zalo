// Vẽ macos/AppIcon.png (1024×1024) cho app "Trợ lý": khối bo góc kiểu macOS, nền
// gradient chàm → tím → hồng, một ngôi sao lấp lánh lớn + hai sao nhỏ.
// Chạy: swift macos/make-icon.swift macos/AppIcon.png
import AppKit

let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "AppIcon.png"
let S: CGFloat = 1024
let rep = NSBitmapImageRep(
  bitmapDataPlanes: nil, pixelsWide: Int(S), pixelsHigh: Int(S), bitsPerSample: 8,
  samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
  bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
let ctx = NSGraphicsContext.current!.cgContext

func rgb(_ hex: UInt32, _ a: CGFloat = 1) -> NSColor {
  NSColor(
    srgbRed: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255,
    blue: CGFloat(hex & 0xff) / 255, alpha: a)
}

// Lưới icon macOS: thân 824×824 ở giữa, bo góc ~185.
let body = NSRect(x: 100, y: 100, width: 824, height: 824)
let squircle = NSBezierPath(roundedRect: body, xRadius: 185, yRadius: 185)

// Bóng đổ nhẹ dưới thân.
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -12), blur: 28, color: rgb(0x1a1040, 0.35).cgColor)
rgb(0x000000).setFill()
squircle.fill()
ctx.restoreGState()

// Nền gradient chéo.
ctx.saveGState()
squircle.addClip()
NSGradient(colors: [rgb(0x2b2fd9), rgb(0x7a3cf0), rgb(0xe14fb4)], atLocations: [0, 0.55, 1],
  colorSpace: .sRGB)!.draw(in: body, angle: -55)
// Quầng sáng góc trên trái cho có chiều sâu.
NSGradient(colors: [rgb(0xffffff, 0.28), rgb(0xffffff, 0)])!
  .draw(fromCenter: NSPoint(x: 300, y: 820), radius: 0, toCenter: NSPoint(x: 300, y: 820), radius: 560, options: [])
ctx.restoreGState()

// Ngôi sao 4 cánh, cạnh cong lõm vào.
func sparkle(_ c: NSPoint, _ r: CGFloat, _ pinch: CGFloat = 0.16) -> NSBezierPath {
  let p = NSBezierPath()
  let tips = [NSPoint(x: c.x, y: c.y + r), NSPoint(x: c.x + r, y: c.y),
              NSPoint(x: c.x, y: c.y - r), NSPoint(x: c.x - r, y: c.y)]
  p.move(to: tips[0])
  for i in 0..<4 {
    let a = tips[i], b = tips[(i + 1) % 4]
    let ctl = NSPoint(x: c.x + (a.x + b.x - 2 * c.x) * pinch, y: c.y + (a.y + b.y - 2 * c.y) * pinch)
    p.curve(to: b, controlPoint1: ctl, controlPoint2: ctl)
  }
  p.close()
  return p
}

ctx.saveGState()
ctx.setShadow(offset: .zero, blur: 40, color: rgb(0xffffff, 0.55).cgColor)
rgb(0xffffff).setFill()
sparkle(NSPoint(x: 470, y: 470), 270).fill()
rgb(0xffffff, 0.95).setFill()
sparkle(NSPoint(x: 735, y: 735), 105).fill()
rgb(0xffffff, 0.85).setFill()
sparkle(NSPoint(x: 760, y: 300), 58).fill()
ctx.restoreGState()

NSGraphicsContext.current = nil
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
print("✓ \(out)")
