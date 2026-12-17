/**
 * Inbox chung cho mọi sale + bảng tổng quan tài khoản. One file, no build step,
 * no webfont — chữ dùng font hệ thống.
 *
 * Lưu ý khi sửa: toàn bộ JS phía trình duyệt nằm trong một template literal của
 * TypeScript, nên KHÔNG dùng backtick, `${`, hay chuỗi có dấu gạch ngược trong đó.
 */
export function page(): string {
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Trợ lý khách</title>
<style>
  /*
   * Phong cách "graphite ink on warm paper" (giống ChatGPT): hoàn toàn đen-trắng,
   * thứ bậc thể hiện bằng độ đậm chữ và khoảng cách chứ không bằng màu. Phân
   * tầng chỉ bằng đường kẻ mảnh 1px rgba(0,0,0,.1), không đổ bóng. Hover luôn là
   * một lớp đen 5%. Bo góc 10px cho nút, dòng, thẻ.
   */
  :root {
    --mist: #f9f9f9; --white: #ffffff; --ink: #0d0d0d; --ash: #5d5d5d; --hollow: #8f8f8f;
    --hair: rgba(0, 0, 0, .1); --veil: rgba(0, 0, 0, .05); --edge: #e6e6e6; --bubble: #f2f2f2;
    --font: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, Roboto, 'Helvetica Neue', sans-serif;
    --r: 10px;
  }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  html, body { height: 100%; }
  body {
    margin: 0; background: var(--white); color: var(--ink);
    font: 400 14px/1.43 var(--font); -webkit-font-smoothing: antialiased;
  }
  .ic { width: 18px; height: 18px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; display: block; }
  .ic.sm { width: 16px; height: 16px; }

  button {
    font: 500 14px/1.2 var(--font); color: var(--ink); background: transparent; border: 0;
    border-radius: var(--r); padding: 7px 10px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
  }
  button:hover:not(:disabled) { background: var(--veil); }
  button:disabled { color: var(--hollow); cursor: default; }
  button.line { border: 1px solid var(--hair); background: var(--white); }
  button.line:hover:not(:disabled) { border-color: rgba(0,0,0,.25); background: var(--white); }
  button.pill { border: 1px solid var(--hair); background: var(--white); border-radius: 999px; padding: 9px 18px; }
  button.pill:hover:not(:disabled) { border-color: rgba(0,0,0,.3); background: var(--white); }
  button.icon { padding: 7px; }
  button.solid { background: var(--ink); color: var(--white); }
  button.solid:hover:not(:disabled) { background: #000; }
  button.solid:disabled { background: var(--edge); color: var(--white); }

  input, textarea {
    font: 400 14px/1.43 var(--font); color: var(--ink); background: var(--white);
    border: 1px solid var(--hair); border-radius: var(--r); padding: 8px 10px; width: 100%; outline: none;
  }
  input:focus, textarea:focus { border-color: rgba(0,0,0,.35); }
  ::placeholder { color: var(--hollow); }
  textarea { resize: vertical; }
  .muted { color: var(--hollow); font-size: 13px; }
  .ash { color: var(--ash); }
  .chip { display: inline-block; font-size: 12px; font-weight: 500; padding: 1px 6px; background: var(--mist); border: 1px solid var(--hair); color: var(--ash); white-space: nowrap; }
  .chip.inv { background: var(--ink); color: var(--white); border-color: var(--ink); }
  .msg.pending { opacity: .55; }
  .chip.party-agency { background: #e8f0fe; color: #1a56c4; border-color: #b6ccf5; }
  .chip.party-brand { background: #fdeee6; color: #b4501a; border-color: #f2c4a8; }
  .chip.party-ncc { background: #f0ecfb; color: #6040b0; border-color: #d2c6f2; }
  .chip.new-friend { background: #2e8b57; color: #fff; border-color: #2e8b57; }
  .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; display: inline-block; border: 1.5px solid var(--hollow); }
  .dot.on { background: var(--ink); border-color: var(--ink); }
  .dot.bad { background: var(--white); border-color: var(--ink); }
  * { scrollbar-width: thin; scrollbar-color: rgba(0,0,0,.18) transparent; }

  /* ── Khung 3 cột: thanh trái xám nhạt | hội thoại trắng | hồ sơ ── */
  .app { height: 100%; display: grid; grid-template-columns: 280px minmax(0, 1fr) 320px; }

  #list { background: var(--mist); border-right: 1px solid var(--hair); display: flex; flex-direction: column; min-height: 0; min-width: 0; }
  .brand { height: 52px; display: flex; align-items: center; gap: 8px; padding: 0 16px; font-size: 15px; font-weight: 600; flex: none; }
  .search { position: relative; margin: 0 10px 6px; flex: none; }
  .search .ic { position: absolute; left: 10px; top: 9px; color: var(--hollow); }
  .search input { padding-left: 34px; background: var(--white); }
  .sec { font-size: 12px; font-weight: 500; color: var(--hollow); padding: 14px 16px 6px; }
  #threads { list-style: none; margin: 0; padding: 0 8px 8px; overflow-y: auto; flex: 1; }
  #threads li { display: flex; gap: 10px; align-items: center; padding: 7px 8px; border-radius: var(--r); cursor: pointer; }
  #threads li:hover, #threads li.active { background: var(--veil); }
  #threads li.active { background: rgba(0,0,0,.07); }
  .t-body { flex: 1; min-width: 0; }
  .t-top, .t-bot { display: flex; gap: 6px; align-items: center; }
  .t-name { flex: 1; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .t-time { font-size: 12px; color: var(--hollow); flex: none; }
  .t-last { flex: 1; color: var(--hollow); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  li.unread .t-name { font-weight: 600; }
  li.unread .t-last { color: var(--ink); }
  .unread-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--ink); flex: none; }
  #threads .empty { cursor: default; color: var(--hollow); padding: 12px 8px; }
  #threads .empty:hover { background: none; }

  .foot { border-top: 1px solid var(--hair); padding: 8px 8px 6px; display: flex; flex-direction: column; gap: 0; flex: none; }
  .acct { display: flex; align-items: center; gap: 10px; padding: 6px 8px; }
  .acct .who { flex: 1; min-width: 0; }
  .acct .nm { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .acct .st { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--ash); }
  .meta-row { font-size: 12px; color: var(--hollow); padding: 2px 8px 4px; }
  .foot-actions { display: flex; gap: 2px; }
  .foot-actions button { font-size: 13px; color: var(--ash); }

  .av {
    width: 32px; height: 32px; border-radius: 50%; flex: none; object-fit: cover; background: var(--edge);
    color: var(--ink); display: inline-flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 600;
  }
  .av.lg { width: 48px; height: 48px; font-size: 18px; }

  /* ── Cột giữa ── */
  #chat { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
  #chat-head { height: 52px; flex: none; display: flex; align-items: center; gap: 10px; padding: 0 12px 0 16px; border-bottom: 1px solid var(--hair); }
  #chat-head .titles { flex: 1; min-width: 0; }
  #chat-head .name { font-size: 15px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #chat-head .sub { font-size: 12px; color: var(--hollow); }
  #back { display: none; }
  .switch { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--ash); cursor: pointer; padding: 6px 8px; border-radius: var(--r); }
  .switch:hover { background: var(--veil); }
  .switch input { width: 15px; height: 15px; accent-color: var(--ink); margin: 0; }

  #banner { flex: none; border-bottom: 1px solid var(--hair); padding: 28px 16px; }
  #banner .inner { max-width: 720px; margin: 0 auto; display: flex; gap: 32px; align-items: flex-start; flex-wrap: wrap; }
  #banner .copy { flex: 1; min-width: 260px; }
  #banner h2 { font-size: 24px; line-height: 1.33; font-weight: 600; margin: 0 0 6px; }
  #banner .lead { font-size: 16px; line-height: 1.5; margin: 0 0 4px; }
  #banner .reason { color: var(--ash); margin: 0 0 16px; }
  #banner .fine { color: var(--hollow); font-size: 13px; margin: 16px 0 0; }
  .qr-card { border: 1px solid var(--hair); border-radius: var(--r); padding: 16px; text-align: center; }
  .qr-card img { width: 200px; height: 200px; display: block; }
  .qr-card .muted { margin-top: 8px; max-width: 200px; }

  #msgs { flex: 1; overflow-y: auto; padding: 24px 16px; }
  #msgs.dash-mode { padding: 0; background: #f8f9fb; }
  .stream { max-width: 768px; margin: 0 auto; display: flex; flex-direction: column; }
  .msg { max-width: 72%; padding: 8px 12px; border-radius: 18px; white-space: pre-wrap; word-wrap: break-word; font-size: 15px; line-height: 1.5; border: 1px solid var(--hair); background: var(--white); align-self: flex-start; margin-top: 12px; }
  .msg.me { align-self: flex-end; background: var(--bubble); border-color: transparent; }
  .msg { position: relative; }
  .msg .fwb { position: absolute; top: 50%; transform: translateY(-50%); right: -36px; opacity: 0; padding: 6px; border-radius: 999px; transition: opacity .12s; }
  .msg.me .fwb { right: auto; left: -36px; }
  .msg:hover .fwb, .msg .fwb:focus { opacity: 1; }
  @media (hover: none) { .msg .fwb { opacity: .45; } }
  .fw-list li.on { background: var(--veil); }
  .fw-list li .ck { width: 18px; height: 18px; border: 1.5px solid var(--hair); border-radius: 5px; flex: none; display: inline-flex; align-items: center; justify-content: center; font-size: 12px; }
  .fw-list li.on .ck { background: var(--ink); border-color: var(--ink); color: var(--white); }
  .fw-prev { font-size: 13px; color: var(--ash); padding: 8px 10px; background: var(--veil); border-radius: 8px; max-height: 64px; overflow: hidden; }
  .msg.cont { margin-top: 3px; }
  .msg.media { padding: 0; border: 0; background: none; }
  .msg.media .att-img { margin: 0; border: 1px solid var(--hair); }
  .msg .from { font-size: 12px; font-weight: 600; color: var(--ash); margin-bottom: 2px; }
  .stamp { font-size: 12px; color: var(--hollow); margin: 4px 4px 0; align-self: flex-start; }
  .stamp.me { align-self: flex-end; }
  .day { align-self: center; font-size: 12px; color: var(--hollow); margin: 20px 0 4px; }
  .day:first-child { margin-top: 0; }
  .att-img { display: block; max-width: 260px; max-height: 320px; border-radius: 12px; margin: 2px -6px 2px; }
  .att-card { display: flex; align-items: center; gap: 8px; color: var(--ink); text-decoration: none; font-weight: 500; word-break: break-word; padding: 2px 0; }
  .att-card:hover { text-decoration: underline; }
  .empty { margin: auto; color: var(--hollow); text-align: center; padding: 30px; }
  .home { max-width: 960px; margin: 0 auto; padding: 24px 20px 36px; }
  .home h2 { margin: 0 0 4px; font-size: 20px; }
  .home .ovw { margin: 12px 0; line-height: 1.5; padding: 10px 12px; background: var(--veil); border-radius: 8px; font-size: 14px; }
  .home ul { list-style: none; margin: 8px 0 0; padding: 0; }
  .home li { padding: 8px 0 8px 12px; border-left: 3px solid var(--hair); margin: 6px 0; font-size: 14px; }
  .home li.khan { border-left-color: #d92d20; }
  .home li.chu_y { border-left-color: #f79009; }
  .home li.tin { border-left-color: #98a2b3; }
  .home .lv { font-weight: 600; font-size: 12px; margin-right: 6px; }
  .home li.khan .lv { color: #d92d20; }
  .home li.chu_y .lv { color: #b54708; }
  .home .asrc { color: var(--hollow); font-size: 11px; margin-left: 4px; }
  .home .row { justify-content: space-between; flex-wrap: wrap; gap: 8px; align-items: baseline; }

  /* ── Dashboard Trung tâm AI Agents (Stitch Elevated Light Mode, responsive container scale) ── */
  .dash { min-height: 100%; background: #f8f9fb; color: #191c1e; container-type: inline-size; }
  .dash-bar { position: sticky; top: 0; z-index: 10; background: rgba(248, 249, 251, .92); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); border-bottom: 1px solid rgba(199, 196, 216, .55); padding: 12px 22px; }
  .dash-bar-in { max-width: 1520px; margin: 0 auto; display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
  .dash-eye { font-size: 10.5px; font-weight: 600; letter-spacing: .04em; color: #464555; display: flex; align-items: center; gap: 6px; margin-bottom: 1px; }
  .dash-eye b { color: #3525cd; font-weight: 600; }
  .dash-h1 { margin: 0; font-size: 20px; line-height: 1.25; font-weight: 600; letter-spacing: -.02em; color: #191c1e; }
  .dash-sub { margin: 2px 0 0; font-size: 12.5px; color: #464555; }
  .dash-sub b { color: #191c1e; font-weight: 500; font-variant-numeric: tabular-nums; }
  .dash-pills { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
  .dpill { display: inline-flex; align-items: center; gap: 6px; padding: 5px 11px; border-radius: 999px; font-size: 12px; font-weight: 500; border: 1px solid rgba(199, 196, 216, .7); background: #ffffff; color: #191c1e; font-variant-numeric: tabular-nums; line-height: 1.2; }
  .dpill.run { background: rgba(111, 251, 190, .38); border-color: rgba(78, 222, 163, .7); color: #005338; }
  .dpill.ready { background: rgba(111, 251, 190, .25); border-color: rgba(78, 222, 163, .55); color: #005338; }
  .dpill.d-warn { background: rgba(255, 218, 214, .55); border-color: rgba(186, 26, 26, .22); color: #93000a; }
  .dpill.clk { cursor: pointer; transition: background .15s, border-color .15s; }
  .dpill.clk:hover { background: #f2f4f6; border-color: rgba(119, 117, 135, .5); }
  .dpill-bar { width: 42px; height: 5px; border-radius: 999px; background: #e7e8ea; overflow: hidden; display: inline-block; }
  .dpill-bar i { display: block; height: 100%; background: #4f46e5; border-radius: 999px; }
  .dpill-ref { width: 30px; height: 30px; padding: 0; border-radius: 999px; border: 1px solid rgba(199, 196, 216, .75); background: #ffffff; color: #464555; justify-content: center; transition: background .15s, color .15s; }
  .dpill-ref:hover { background: #f2f4f6; color: #191c1e; }
  .dpulse { position: relative; width: 7px; height: 7px; display: inline-flex; flex: none; }
  .dpulse::before { content: ''; position: absolute; inset: 0; border-radius: 50%; background: #006e4b; opacity: .7; animation: dPing 1.4s cubic-bezier(0, 0, .2, 1) infinite; }
  .dpulse::after { content: ''; position: relative; width: 7px; height: 7px; border-radius: 50%; background: #005338; }
  @keyframes dPing { 75%, 100% { transform: scale(2.1); opacity: 0; } }
  .ddot { width: 6px; height: 6px; border-radius: 50%; display: inline-block; flex: none; background: #005338; }
  .ddot.err { background: #ba1a1a; }

  .dash-body { max-width: 1520px; margin: 0 auto; padding: 16px 22px 32px; }
  .ag-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 13px; }
  .ag-card { background: #ffffff; border: 1px solid rgba(199, 196, 216, .68); border-radius: 14px; padding: 15px 18px; display: flex; flex-direction: column; justify-content: space-between; box-shadow: 0 1px 2px rgba(17, 24, 39, .04), 0 4px 10px rgba(17, 24, 39, .025); transition: box-shadow .2s, border-color .2s; min-width: 0; }
  .ag-card:hover { box-shadow: 0 6px 20px rgba(17, 24, 39, .06); border-color: rgba(199, 196, 216, .95); }
  .ag-card.is-feat { border-top: 2px solid #4f46e5; }
  .ag-card.is-run { border-color: #4edea3; box-shadow: 0 0 0 1px rgba(78, 222, 163, .4), 0 4px 14px rgba(0, 83, 56, .06); }
  .ag-card.is-err { border-color: rgba(186, 26, 26, .42); }

  .ag-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
  .ag-id { display: flex; align-items: flex-start; gap: 11px; min-width: 0; }
  .ag-ico { width: 36px; height: 36px; border-radius: 10px; display: flex; align-items: center; justify-content: center; flex: none; }
  .ag-ico svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  .ag-ico.indigo { background: rgba(226, 223, 255, .75); color: #3525cd; }
  .ag-ico.sky { background: rgba(201, 230, 255, .72); color: #006591; }
  .ag-ico.blue { background: rgba(201, 230, 255, .52); color: #006591; }
  .ag-ico.rose { background: rgba(255, 218, 214, .55); color: #93000a; }
  .ag-ico.mint { background: rgba(111, 251, 190, .48); color: #005338; }
  .ag-ico.violet { background: rgba(226, 223, 255, .62); color: #3323cc; }
  .ag-title { margin: 0; font-size: 14.5px; line-height: 1.3; font-weight: 600; letter-spacing: -.01em; color: #191c1e; }
  .ag-sub { margin: 2px 0 0; font-size: 12px; line-height: 1.38; color: #464555; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }

  .ag-kind { display: inline-flex; align-items: center; gap: 5px; font-size: 10.5px; font-weight: 600; letter-spacing: .02em; padding: 3px 9px; border-radius: 999px; white-space: nowrap; flex: none; background: #edeef0; color: #464555; }
  .ag-kind.indigo { background: rgba(226, 223, 255, .65); color: #3525cd; }
  .ag-kind.browser { background: #2e3132; color: #f0f1f3; }
  .ag-kind.violet { background: rgba(226, 223, 255, .6); color: #3323cc; }
  .ag-kind .kdot { width: 6px; height: 6px; border-radius: 50%; background: #4edea3; }

  .ag-metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-top: 13px; }
  .ag-m { min-width: 0; }
  .ag-m .v { font-size: 22px; line-height: 1.18; font-weight: 600; letter-spacing: -.02em; color: #191c1e; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .ag-m .v.d-err { color: #ba1a1a; }
  .ag-m .v.d-warn { color: #b45309; }
  .ag-m .l { font-size: 11.5px; color: #464555; margin-top: 2px; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  .ag-strip { margin-top: 11px; padding: 7px 10px; border-radius: 9px; background: #f2f4f6; border: 1px solid rgba(199, 196, 216, .42); display: flex; align-items: center; gap: 8px; font-size: 12px; line-height: 1.38; color: #464555; min-width: 0; }
  .ag-strip.indigo { background: rgba(226, 223, 255, .32); border-color: rgba(195, 192, 255, .55); color: #191c1e; }
  .ag-strip.live { background: rgba(111, 251, 190, .34); border-color: rgba(78, 222, 163, .65); color: #005338; }
  .ag-strip svg { width: 14px; height: 14px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  .ag-strip .stxt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; }
  .ag-strip .stxt b { color: #191c1e; font-weight: 600; }
  .ag-strip.indigo .stxt .hi { color: #3525cd; font-weight: 600; }
  .ag-strip.indigo .stxt .due { color: #ba1a1a; font-weight: 600; }
  .ag-strip.live .stxt b { color: #005338; }
  .ag-strip .ok { color: #005338; font-weight: 600; }
  .ag-strip .bad { color: #ba1a1a; font-weight: 600; }

  .ag-acts { margin-top: 12px; padding-top: 10px; border-top: 1px solid rgba(199, 196, 216, .42); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .ag-btn { height: 31px; padding: 0 11px; border-radius: 8px; font-size: 12px; font-weight: 500; transition: background .15s, border-color .15s, transform .1s; white-space: nowrap; }
  .ag-btn:active:not(:disabled) { transform: scale(.97); }
  .ag-btn.pri { background: #4f46e5; color: #ffffff; }
  .ag-btn.pri:hover:not(:disabled) { background: #3525cd; }
  .ag-btn.dark { background: #2e3132; color: #f0f1f3; }
  .ag-btn.dark:hover:not(:disabled) { background: #191c1e; }
  .ag-btn.out { background: #ffffff; color: #191c1e; border: 1px solid rgba(199, 196, 216, .88); }
  .ag-btn.out:hover:not(:disabled) { background: #f2f4f6; }
  .ag-btn.stop { background: rgba(255, 218, 214, .45); color: #ba1a1a; border: 1px solid rgba(186, 26, 26, .32); }
  .ag-btn.stop:hover:not(:disabled) { background: rgba(255, 218, 214, .8); }
  .ag-btn.ghost { background: transparent; color: #464555; padding: 0 8px; }
  .ag-btn.ghost:hover:not(:disabled) { background: #f2f4f6; color: #191c1e; }
  .ag-btn.right { margin-left: auto; }

  /* ── Khối Việc cần chú ý hôm nay (2 cột Stitch) ── */
  .att-sec { margin-top: 20px; }
  .att-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px; flex-wrap: wrap; }
  .att-head-l { display: flex; align-items: center; gap: 7px; }
  .att-head-l svg { width: 16px; height: 16px; color: #464555; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  .att-head h2 { margin: 0; font-size: 15px; font-weight: 600; color: #191c1e; }
  .att-head span { font-size: 12px; color: #464555; }
  .att-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 13px; align-items: start; }
  .dash-att-card { background: #ffffff; border: 1px solid rgba(199, 196, 216, .68); border-radius: 14px; padding: 16px 18px; display: flex; flex-direction: column; align-items: stretch; justify-content: space-between; box-shadow: 0 1px 2px rgba(17, 24, 39, .04), 0 4px 10px rgba(17, 24, 39, .025); min-width: 0; }
  .att-alerts { max-height: 440px; overflow-y: auto; padding-right: 2px; }
  .att-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 11px; }
  .att-top h3 { margin: 0; font-size: 14.5px; font-weight: 600; color: #191c1e; }
  .att-badge { font-size: 10.5px; font-weight: 600; padding: 2px 8px; border-radius: 999px; background: rgba(226, 223, 255, .55); color: #3525cd; }
  .att-badge.mut { background: transparent; color: #464555; padding: 0; font-weight: 500; }

  @container (min-width: 1300px) {
    .dash-bar { padding: 14px 28px; }
    .dash-body { padding: 18px 28px 36px; }
    .ag-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 15px; }
    .ag-card { padding: 17px 19px; }
    .ag-m .v { font-size: 24px; }
  }
  @container (max-width: 740px) {
    .dash-bar { padding: 12px 14px; }
    .dash-body { padding: 14px 14px 28px; }
    .ag-grid, .att-grid { grid-template-columns: 1fr; }
  }

  .cal-list { display: flex; flex-direction: column; }
  .cal-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 0; border-bottom: 1px solid rgba(199, 196, 216, .45); cursor: pointer; }
  .cal-row:last-child { border-bottom: 0; }
  .cal-row:hover .cal-t { color: #3525cd; }
  .cal-row-l { display: flex; align-items: center; gap: 12px; min-width: 0; flex: 1; }
  .cal-tm { font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; padding: 4px 9px; border-radius: 7px; background: #edeef0; color: #191c1e; flex: none; }
  .cal-tm.next { background: rgba(226, 223, 255, .7); color: #3525cd; }
  .cal-t { font-size: 13.5px; font-weight: 500; color: #191c1e; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cal-s { font-size: 12px; color: #464555; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 1px; }
  .mail-bar { margin-top: 14px; padding: 10px 14px; border-radius: 10px; background: #f2f4f6; display: flex; align-items: center; justify-content: space-between; gap: 10px; cursor: pointer; text-decoration: none; color: #191c1e; transition: background .15s; }
  .mail-bar:hover { background: #e7e8ea; }
  .mail-bar-l { display: flex; align-items: center; gap: 9px; font-size: 13px; font-weight: 500; }
  .mail-bar-l svg { width: 17px; height: 17px; color: #ba1a1a; fill: none; stroke: currentColor; stroke-width: 1.8; }
  .mail-bar-r { font-size: 12.5px; font-weight: 500; color: #3525cd; }

  .ai-ovw { padding: 12px 14px; border-radius: 12px; background: rgba(226, 223, 255, .28); border: 1px solid rgba(195, 192, 255, .55); font-size: 13px; line-height: 1.55; color: #191c1e; margin-bottom: 12px; }
  .ai-ovw b { color: #3525cd; font-weight: 600; }
  .dash-att-card details.ag { border: 1px solid rgba(199, 196, 216, .6); border-radius: 10px; padding: 0; margin: 8px 0 0; overflow: hidden; background: #ffffff; }
  .dash-att-card details.ag summary { padding: 10px 14px; font-size: 13.5px; display: flex; align-items: center; gap: 8px; cursor: pointer; list-style: none; }
  .dash-att-card details.ag summary:hover { background: #f8f9fb; }
  .dash-att-card details.ag ul { margin: 0; padding: 8px 14px 12px; border-top: 1px solid rgba(199, 196, 216, .4); background: rgba(242, 244, 246, .55); list-style: none; }
  .dash-att-card details.ag li { border-left: 3px solid rgba(199, 196, 216, .7); padding: 5px 0 5px 10px; margin: 4px 0; font-size: 12.5px; color: #464555; }
  .dash-att-card details.ag li.khan { border-left-color: #ba1a1a; color: #191c1e; }
  .dash-att-card details.ag li.chu_y { border-left-color: #d97706; }
  .dash-att-card details.ag .cnt { font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; }
  .dash-att-card details.ag .cnt.khan { background: #ffdad6; color: #ba1a1a; }
  .dash-att-card details.ag .cnt.chu_y { background: rgba(255, 218, 214, .5); color: #93000a; }
  .dash-att-card details.ag .cnt.tin { background: #edeef0; color: #464555; }
  .site-kinds { display: flex; flex-wrap: wrap; gap: 6px; margin: 14px 0 0; }
  .site-kinds button { font-size: 13px; padding: 5px 12px; border: 1px solid var(--hair); background: var(--mist); color: var(--ash); border-radius: 999px; }
  .site-kinds button.on { background: var(--ink); color: var(--white); border-color: var(--ink); }
  .site-kinds b { font-variant-numeric: tabular-nums; margin-left: 5px; }
  .nav .bad { background: #d92d20; color: #fff; border-radius: 999px; font-size: 11px; padding: 0 6px; margin-left: 6px; font-weight: 600; }
  #brand-home { cursor: pointer; }
  .welcome { margin: 18vh auto 0; text-align: center; max-width: 420px; }
  .welcome h2 { font-size: 24px; line-height: 1.33; font-weight: 600; margin: 0 0 6px; }
  .welcome p { color: var(--ash); margin: 0; font-size: 15px; line-height: 1.5; }

  #composer { flex: none; padding: 0 16px 10px; }
  .compose { max-width: 768px; margin: 0 auto; position: relative; }
  .emo-pop { position: absolute; bottom: calc(100% + 6px); left: 0; background: var(--white); border: 1px solid var(--hair); border-radius: 14px; box-shadow: 0 8px 28px rgba(0,0,0,.15); padding: 8px; display: grid; grid-template-columns: repeat(10, 1fr); gap: 2px; width: min(380px, calc(100vw - 32px)); z-index: 8; }
  .emo-pop button, .rx-pop button { font-size: 20px; line-height: 1; padding: 6px; border-radius: 8px; }
  .rx-pop { position: fixed; display: flex; gap: 2px; background: var(--white); border: 1px solid var(--hair); border-radius: 999px; box-shadow: 0 6px 20px rgba(0,0,0,.15); padding: 4px 6px; z-index: 30; }
  .rx-pop .err { font-size: 12px; color: #b42318; align-self: center; padding: 0 6px; }
  .msg .rxb { position: absolute; top: 50%; transform: translateY(-50%); right: -68px; opacity: 0; padding: 6px; border-radius: 999px; transition: opacity .12s; font-size: 14px; line-height: 1; }
  .msg.me .rxb { right: auto; left: -68px; }
  .msg:hover .rxb, .msg .rxb:focus { opacity: 1; }
  @media (hover: none) { .msg .rxb { opacity: .45; } }
  #suggestion { display: none; margin-bottom: 8px; padding: 8px 12px; border-radius: var(--r); background: var(--mist); border: 1px solid var(--hair); font-size: 13px; color: var(--ash); }
  #suggestion.show { display: block; }
  .box { border: 1px solid var(--hair); border-radius: 18px; padding: 8px 8px 8px 14px; display: flex; align-items: flex-end; gap: 4px; background: var(--white); }
  .box:focus-within { border-color: rgba(0,0,0,.25); }
  #text { border: 0; padding: 7px 0; min-height: 36px; max-height: 200px; resize: none; font-size: 15px; line-height: 1.5; }
  #b-send { width: 34px; height: 34px; padding: 0; justify-content: center; border-radius: 50%; }
  .hint { max-width: 768px; margin: 6px auto 0; display: flex; justify-content: space-between; gap: 8px; font-size: 12px; color: var(--hollow); }
  #send-err { color: var(--ink); font-weight: 500; }
  #img-preview { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; padding: 6px; border: 1px solid var(--hair); border-radius: var(--r); background: var(--white); font-size: 13px; color: var(--ash); }
  #img-preview[hidden] { display: none; }
  #file-ic { display: flex; color: var(--ash); }
  #img-preview img { max-height: 96px; max-width: 160px; border-radius: 8px; display: block; }
  #img-preview .grow { flex: 1; min-width: 0; }
  .reacts { display: flex; flex-wrap: wrap; gap: 4px; margin-top: -6px; align-self: flex-start; position: relative; z-index: 1; padding-left: 8px; }
  .reacts.me { align-self: flex-end; padding: 0 8px 0 0; }
  .react { font-size: 13px; line-height: 1; padding: 3px 7px; border-radius: 12px; border: 1px solid var(--hair); background: var(--white); cursor: default; white-space: nowrap; }

  /* ── Cột phải: các mục ngăn bằng đường kẻ mảnh, không có thẻ nổi ── */
  #side { border-left: 1px solid var(--hair); overflow-y: auto; min-height: 0; }
  .side-head { height: 52px; display: flex; align-items: center; padding: 0 16px; font-weight: 600; border-bottom: 1px solid var(--hair); position: sticky; top: 0; background: var(--white); }
  .side-head .grow { flex: 1; }
  .sect { padding: 16px; border-bottom: 1px solid var(--hair); }
  .sect h3 { font-size: 13px; font-weight: 600; margin: 0 0 10px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  #rel-body .k { margin-top: 10px; }
  #rel-body .touch { margin-top: 10px; padding: 8px 10px; border-left: 3px solid var(--ink); color: var(--ink); }
  #rel-body .acts { display: flex; gap: 8px; margin-top: 10px; }
  .sect h3 button { font-size: 13px; font-weight: 500; color: var(--ash); padding: 4px 8px; margin: -4px -8px; }
  #side-empty { padding: 16px; }
  .profile { display: flex; gap: 12px; align-items: center; margin-bottom: 12px; }
  .profile .nm { font-weight: 600; font-size: 15px; }
  dl { display: grid; grid-template-columns: 88px 1fr; gap: 6px 10px; margin: 0; font-size: 13px; }
  dt { color: var(--hollow); }
  dd { margin: 0; word-break: break-word; }
  ul.plain { margin: 2px 0 0; padding-left: 16px; font-size: 13px; }
  .k { font-size: 12px; font-weight: 600; color: var(--ash); margin-top: 10px; }
  .tags { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 10px; }
  .warn { margin: 12px 16px 0; padding: 12px; border-radius: var(--r); background: var(--ink); color: var(--white); }
  .warn b { display: block; margin-bottom: 2px; }
  .warn #human-reason { color: rgba(255,255,255,.75); font-size: 13px; margin-bottom: 8px; }
  .warn button { background: var(--white); color: var(--ink); font-size: 13px; }
  .warn button:hover:not(:disabled) { background: var(--edge); }
  .row { display: flex; gap: 8px; align-items: center; }
  #thread-id { padding: 12px 16px; font-size: 12px; color: var(--hollow); word-break: break-all; }

  #b-notes-toggle { display: none; }
  @media (max-width: 1100px) {
    .app { grid-template-columns: 260px minmax(0, 1fr); }
    #side { display: none; }
    #b-notes-toggle { display: inline-flex; }
    .app.notes-open #side { display: block; position: fixed; right: 0; top: 0; bottom: 0; width: min(340px, 92vw); background: var(--white); z-index: 5; }
    .scrim { display: none; }
    .app.notes-open .scrim { display: block; position: fixed; inset: 0; background: rgba(0,0,0,.5); z-index: 4; }
  }
  @media (min-width: 1101px) { .scrim { display: none; } #b-side-close { display: none; } }
  @media (max-width: 700px) {
    .app { grid-template-columns: minmax(0, 1fr); }
    #list { border-right: 0; }
    .app #chat { display: none; }
    .app.in-chat #chat { display: flex; }
    .app.in-chat #list { display: none; }
    #back { display: inline-flex; }
    .msg { max-width: 86%; }
    #auto-label { display: none; }
  }
  /* ── Nhiều tài khoản: bộ lọc theo sale, bảng tổng quan ── */
  .filters { display: flex; gap: 6px; margin: 0 10px 6px; flex: none; }
  select {
    font: 400 14px/1.43 var(--font); color: var(--ink); background: var(--white); border: 1px solid var(--hair);
    border-radius: var(--r); padding: 7px 8px; flex: 1; min-width: 0; outline: none;
  }
  select:focus { border-color: rgba(0,0,0,.35); }
  button.toggle { border: 1px solid var(--hair); background: var(--white); font-size: 13px; color: var(--ash); white-space: nowrap; }
  button.toggle.on { background: var(--ink); border-color: var(--ink); color: var(--white); }
  .t-sale { font-size: 12px; color: var(--ash); flex: none; max-width: 90px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .foot .nav { justify-content: flex-start; width: 100%; min-width: 0; padding: 6px 6px; font-size: 13px; gap: 7px; }
  .foot .grp { font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--hollow); padding: 8px 8px 2px; }
  .foot .grp:first-child { padding-top: 2px; }
  .foot .navs { display: grid; grid-template-columns: 1fr 1fr; gap: 2px; }
  .foot .nav .lbl { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: flex; align-items: center; }
  .foot .nav .lbl .conn-dot { flex: none; width: 7px; height: 7px; margin: 0 5px 0 0; padding: 0; border-radius: 50%; box-shadow: none; }
  .foot .nav .bad { margin-left: auto; flex: none; }
  .foot { position: relative; }
  .nav-pop { position: absolute; left: 8px; right: 8px; bottom: calc(100% - 2px); background: var(--white); border: 1px solid var(--hair);
    border-radius: 12px; box-shadow: 0 10px 30px rgba(0,0,0,.14); padding: 6px; z-index: 40; }
  .foot .navs.nav-bar { grid-template-columns: minmax(0, 1fr) auto; }
  #b-navmenu { border: 1px solid var(--hair); background: var(--white); }
  #b-navmenu[aria-expanded="true"] { background: var(--veil); }
  #b-navmenu .bad + svg, #b-navmenu .lbl + svg { margin-left: auto; }
  #b-navmenu .bad { margin-right: 0; }
  .foot .nav.active { background: rgba(0,0,0,.07); }

  #overview { flex: 1; overflow-y: auto; padding: 24px 16px; }
  .ov { max-width: 980px; margin: 0 auto; }
  .ov h2 { font-size: 24px; line-height: 1.33; font-weight: 600; margin: 0 0 4px; }
  .ov .lead { color: var(--ash); margin: 0; }
  .sites { margin-bottom: 28px; }
  .site-stages { display: flex; flex-wrap: wrap; gap: 6px; margin: 16px 0 12px; }
  .site-stages button { font-size: 13px; padding: 4px 10px; border: 1px solid var(--hair); background: var(--white); }
  .site-stages button.on { background: var(--ink); color: var(--white); border-color: var(--ink); }
  .site-stages b { font-variant-numeric: tabular-nums; margin-left: 4px; }
  table.site-tbl tr.site { cursor: pointer; }
  table.site-tbl tr.site:hover td { background: var(--mist); }
  table.site-tbl tr.site.done td { color: var(--hollow); }
  table.site-tbl .late { font-weight: 600; text-decoration: underline; }
  table.site-tbl tr.site.hot td:first-child { box-shadow: inset 3px 0 0 var(--ink); }
  table.site-tbl .dchip { margin: 4px 4px 0 0; }
  .site-goals { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; margin-top: 16px; }
  .goal { border: 1px solid var(--hair); background: var(--white); padding: 14px 16px; cursor: pointer; display: flex; flex-direction: column; gap: 8px; }
  .goal:hover { border-color: var(--ash); }
  .goal.on { border-color: var(--ink); box-shadow: inset 0 0 0 1px var(--ink); }
  .goal .hd { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
  .goal .hd b { font-size: 16px; }
  .goal .left { font-size: 13px; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .goal .left.hot { font-weight: 700; background: var(--ink); color: var(--white); padding: 1px 6px; }
  .goal .bar { display: flex; gap: 2px; height: 14px; }
  .goal .bar i { flex: 1; min-width: 4px; border: 1px solid var(--hair); background: var(--white); }
  .goal .bar i.s-chot { background: var(--ink); border-color: var(--ink); }
  .goal .bar i.s-khao_sat, .goal .bar i.s-co_gia { background: var(--ash); border-color: var(--ash); }
  .goal .bar i.s-da_noi { background: var(--hollow); border-color: var(--hollow); }
  .goal .bar i.s-da_gui { background: var(--edge); }
  .goal .bar i.gap { border-style: dashed; }
  .goal .nums { font-size: 13px; color: var(--ash); font-variant-numeric: tabular-nums; }
  .goal .nums b { color: var(--ink); }
  .goal .urg { font-size: 13px; }
  .goal .urg b { font-weight: 700; }
  .goal-add { border: 1px dashed var(--hair); background: transparent; color: var(--ash); font-size: 13px; padding: 14px 16px; text-align: left; cursor: pointer; }
  .goal-form { display: grid; grid-template-columns: 1fr 80px 140px; gap: 6px; }
  .goal-form input { font: 400 13px/1.4 var(--font); padding: 5px 7px; border: 1px solid var(--hair); background: var(--white); color: var(--ink); min-width: 0; }
  .goal-form .wide { grid-column: 1 / -1; }
  .goal-form .acts { grid-column: 1 / -1; display: flex; gap: 6px; justify-content: flex-end; }
  .goal-legend { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 12px; color: var(--ash); margin-top: 8px; }
  .goal-legend i { display: inline-block; width: 10px; height: 10px; border: 1px solid var(--hair); margin-right: 4px; vertical-align: -1px; }
  table.site-tbl td.ed { background: var(--mist); padding: 14px; }
  .site-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px 12px; }
  .site-form label { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--ash); }
  .site-form label.wide { grid-column: 1 / -1; }
  .site-form input, .site-form select, .site-form textarea { font: 400 14px/1.4 var(--font); padding: 6px 8px; border: 1px solid var(--hair); background: var(--white); color: var(--ink); }
  .site-log { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--hair); }
  .site-log input { flex: 1; min-width: 200px; font: 400 14px/1.4 var(--font); padding: 6px 8px; border: 1px solid var(--hair); }
  .site-acts { display: flex; gap: 8px; justify-content: flex-end; margin-top: 12px; flex-wrap: wrap; }
  details.proj-rest { border-top: 1px solid var(--hair); padding-top: 16px; }
  details.proj-rest > summary { cursor: pointer; list-style: none; display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
  details.proj-rest > summary::-webkit-details-marker { display: none; }
  details.proj-rest > summary h2 { font-size: 18px; margin: 0; }
  details.proj-rest > summary::before { content: '▸'; color: var(--hollow); }
  details.proj-rest[open] > summary::before { content: '▾'; }
  details.proj-rest[open] > summary { margin-bottom: 8px; }
  .kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin: 20px 0 24px; }
  .kpi { border: 1px solid var(--hair); border-radius: var(--r); padding: 12px 14px; }
  .kpi .v { font-size: 24px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .kpi .l { font-size: 12px; color: var(--hollow); }
  .ov h3 { font-size: 15px; font-weight: 600; margin: 0 0 8px; display: flex; align-items: center; gap: 8px; }
  .tbl { overflow-x: auto; border: 1px solid var(--hair); border-radius: var(--r); }
  table.accts { width: 100%; border-collapse: collapse; font-size: 13px; min-width: 760px; }
  .accts th { text-align: left; font-weight: 500; color: var(--hollow); font-size: 12px; padding: 8px 10px; border-bottom: 1px solid var(--hair); white-space: nowrap; }
  .accts td { padding: 9px 10px; border-bottom: 1px solid var(--hair); vertical-align: middle; }
  .accts tr:last-child td { border-bottom: 0; }
  .accts .num { text-align: right; font-variant-numeric: tabular-nums; }
  .accts .nm { font-weight: 500; }
  .accts .st { display: flex; align-items: center; gap: 6px; white-space: nowrap; }
  .accts .why { font-size: 12px; color: var(--hollow); max-width: 260px; }
  .accts .acts { display: flex; gap: 2px; justify-content: flex-end; }
  .accts .acts button { font-size: 13px; color: var(--ash); padding: 5px 8px; white-space: nowrap; }
  .accts .acts button.solid { color: var(--white); }
  a.waitlink { color: var(--ink); font-weight: 600; }
  .addform { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
  .addform input { width: auto; flex: 1; min-width: 160px; }
  #qr-panel { border: 1px solid var(--hair); border-radius: var(--r); padding: 16px; margin-bottom: 24px; display: flex; gap: 24px; align-items: center; flex-wrap: wrap; }
  #qr-panel img { width: 200px; height: 200px; display: block; }
  #qr-panel .copy { flex: 1; min-width: 220px; }
  #qr-panel .big { font-size: 16px; font-weight: 600; margin-bottom: 4px; }
  .readonly { max-width: 768px; margin: 0 auto; padding: 10px 14px; border: 1px dashed var(--hair); border-radius: 18px; color: var(--hollow); font-size: 13px; text-align: center; }
  /* Trang tổng quan không có khách nào để xem hồ sơ: bỏ hẳn cột phải. */
  @media (min-width: 701px) { .app.ov-mode { grid-template-columns: 280px minmax(0, 1fr); } }
  .app.ov-mode #side, .app.ov-mode .scrim { display: none !important; }

  /* ── Bộ nhớ dự án (nhóm Zalo) ── */
  .health { font-size: 12px; font-weight: 600; padding: 1px 8px; border-radius: 999px; border: 1px solid var(--hair); white-space: nowrap; }
  .health.vuong, .health.cham { background: var(--ink); color: var(--white); border-color: var(--ink); }
  .grp { font-size: 12px; font-weight: 600; color: var(--ash); margin: 14px 0 4px; display: flex; justify-content: space-between; gap: 8px; }
  .grp:first-child { margin-top: 0; }
  .it { display: flex; gap: 8px; align-items: flex-start; padding: 6px 4px; border-radius: 8px; font-size: 13px; }
  .it:hover { background: var(--veil); }
  .it input { width: 15px; height: 15px; margin: 2px 0 0; accent-color: var(--ink); flex: none; }
  .it-body { flex: 1; min-width: 0; }
  .it-title { word-break: break-word; }
  .it.done .it-title { text-decoration: line-through; color: var(--hollow); }
  .it-meta { font-size: 12px; color: var(--hollow); word-break: break-word; }
  .it.late .due { color: var(--ink); font-weight: 600; }
  .it .edit { font-size: 12px; color: var(--hollow); padding: 2px 6px; }
  .proj-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; margin: 16px 0 28px; }
  .pcard { border: 1px solid var(--hair); border-radius: var(--r); padding: 12px 14px; display: flex; flex-direction: column; gap: 6px; }
  .pcard .top { display: flex; gap: 8px; align-items: center; }
  .pcard .nm { flex: 1; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pcard .sum { font-size: 13px; color: var(--ash); }
  .pcard .ft { display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: var(--hollow); }
  .deal { border: 1px solid var(--hair); border-radius: 8px; padding: 8px 10px; margin-bottom: 8px; font-size: 13px; }
  .deal .top { display: flex; gap: 8px; align-items: baseline; }
  .deal .nm { flex: 1; min-width: 0; font-weight: 600; word-break: break-word; }
  .deal .val { font-weight: 600; white-space: nowrap; }
  .deal .sub { font-size: 12px; color: var(--ash); }
  .deal .warn { font-size: 12px; color: var(--ink); margin-top: 4px; }
  .deal .acts { display: flex; gap: 6px; margin-top: 6px; }
  .deal .acts button { font-size: 12px; padding: 2px 8px; }
  .deal pre { font-size: 11px; white-space: pre-wrap; word-break: break-word; background: var(--veil); padding: 6px; border-radius: 6px; margin: 6px 0 0; max-height: 240px; overflow: auto; }
  .pcard .deals { font-size: 12px; color: var(--ash); }
  .owner-box { border: 1px solid var(--hair); border-radius: var(--r); padding: 10px 12px; margin-bottom: 12px; }
  .owner-box .grp { margin-top: 0; font-size: 14px; color: var(--ink); }
  .it .proj { font-size: 12px; color: var(--ash); }
  .mem { display: flex; gap: 10px; align-items: flex-start; padding: 7px 4px; border-radius: 8px; font-size: 13px; }
  .mem:hover { background: var(--veil); }
  .mem .av { width: 28px; height: 28px; font-size: 12px; }
  .mem-body { flex: 1; min-width: 0; }
  .mem-name { font-weight: 500; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .mem-sub { font-size: 12px; color: var(--ash); word-break: break-word; }
  .mem-sub a { color: var(--ink); }
  .mem .edit { font-size: 12px; color: var(--hollow); padding: 2px 6px; }
  .log-day { font-size: 12px; font-weight: 600; color: var(--ash); margin: 12px 0 2px; }
  .log-day:first-child { margin-top: 0; }
  ul.log { margin: 0; padding-left: 16px; font-size: 13px; }
  ul.log li { margin: 2px 0; }
  #proj-log.clip { max-height: 320px; overflow: hidden; -webkit-mask-image: linear-gradient(#000 80%, transparent); mask-image: linear-gradient(#000 80%, transparent); }
  table.dir td, table.dir th { vertical-align: top; }
  table.dir a { color: var(--ink); }
  .rep { border: 1px solid var(--hair); border-radius: var(--r); padding: 14px 16px; margin: 0 0 24px; }
  .rep .row { justify-content: space-between; flex-wrap: wrap; gap: 8px; }
  .rep .ovw { margin: 10px 0 4px; line-height: 1.5; }
  .rep h4 { margin: 14px 0 6px; font-size: 13px; }
  .rep ul { margin: 0; padding: 0; list-style: none; }
  .rep li { padding: 6px 0 6px 10px; border-left: 3px solid var(--hair); margin: 4px 0; font-size: 13px; }
  .rep li.khan { border-left-color: #d92d20; }
  .rep li.chu_y { border-left-color: #f79009; }
  .rep li.tin { border-left-color: #98a2b3; }
  .rep li .asrc { color: var(--hollow); font-size: 11px; margin-left: 4px; }
  .rep .lv { font-weight: 600; font-size: 12px; margin-right: 6px; }
  .rep li.khan .lv { color: #d92d20; }
  .rep li.chu_y .lv { color: #b54708; }
  .ag { border-top: 1px solid var(--veil); }
  .ag:first-of-type { border-top: 0; }
  .ag > summary { cursor: pointer; list-style: none; padding: 7px 0; font-size: 13px; display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
  .ag > summary::-webkit-details-marker { display: none; }
  .ag > summary::before { content: '▸'; color: var(--hollow); font-size: 11px; width: 10px; }
  .ag[open] > summary::before { content: '▾'; }
  .ag .cnt { font-size: 11px; font-weight: 600; padding: 0 6px; border-radius: 999px; background: var(--veil); color: var(--hollow); }
  .ag .cnt.khan { background: #fee4e2; color: #b42318; }
  .ag .cnt.chu_y { background: #fef0c7; color: #b54708; }
  .ag ul { margin: 0 0 8px 18px !important; }
  .ag li { margin: 2px 0 !important; padding: 3px 0 3px 10px !important; cursor: pointer; }
  .ag li .at { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .ag li.full .at { display: block; }
  .ag li .lv { display: none; }
  .ag-warn { font-size: 12px; color: #b54708; margin-top: 4px; }
  .rep .pp { padding: 8px 0; border-top: 1px solid var(--veil); font-size: 13px; }
  .rep .pp:first-child { border-top: 0; }
  .digest { border: 1px solid var(--hair); border-radius: var(--r); padding: 12px 14px; margin: 0 0 28px; }
  .digest .row { justify-content: space-between; flex-wrap: wrap; gap: 8px; }
  pre.plaintext { white-space: pre-wrap; word-break: break-word; font: inherit; font-size: 13px; margin: 10px 0 0; padding: 10px 12px; background: var(--veil); border-radius: 8px; }
  #remind-box textarea { width: 100%; }
  #remind-box .row { justify-content: space-between; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  #projects-view { flex: 1; overflow-y: auto; padding: 24px 16px; }
  /* ── Săn khách: tín hiệu tuyển dụng + Facebook ── */
  #hunt-view { flex: 1; overflow-y: auto; padding: 24px 16px; }
  .hunt-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
  .hunt-head .row { gap: 6px; }
  .srcs { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; margin: 20px 0; }
  .src { border: 1px solid var(--hair); border-radius: var(--r); padding: 10px 12px; font-size: 13px; }
  .src b { display: flex; align-items: center; gap: 8px; font-weight: 600; }
  .src-msg { font-size: 12px; color: var(--hollow); margin-top: 4px; word-break: break-word; }
  .src-msg.bad { color: var(--ink); font-weight: 500; }
  .hunt-note { border: 1px solid var(--ink); border-radius: var(--r); padding: 10px 14px; margin-bottom: 16px; font-size: 13px; }
  .tabs { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; }
  .tabs button { border: 1px solid var(--hair); background: var(--white); font-size: 13px; color: var(--ash); }
  .tabs button.on { background: var(--ink); border-color: var(--ink); color: var(--white); }
  .lcard { border: 1px solid var(--hair); border-radius: var(--r); padding: 12px 14px; margin-bottom: 10px; }
  .lcard.hot { border-left: 3px solid var(--ink); }
  .lcard .top { display: flex; justify-content: space-between; gap: 12px; }
  .lcard .nm { font-weight: 600; font-size: 15px; }
  .lcard .sc { font-weight: 600; font-size: 18px; font-variant-numeric: tabular-nums; }
  .lcard .chips { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 4px; }
  .lcard ul { margin: 8px 0 0; padding-left: 18px; font-size: 13px; }
  .lcard ul li { margin: 2px 0; }
  .lcard a { color: var(--ink); }
  .lcard .meta { font-size: 12px; color: var(--hollow); }
  .lcard .sub { font-size: 12px; color: var(--hollow); margin-top: 8px; }
  .lcard .post { margin-top: 6px; white-space: pre-wrap; font-size: 13px; word-break: break-word; }
  .lcard .acts { display: flex; gap: 6px; margin-top: 10px; flex-wrap: wrap; }
  /* ── Bộ nhớ chung ── */
  #memory-view { flex: 1; overflow-y: auto; padding: 24px 16px; }
  /* ── WhatsApp ── */
  .t-sale.wa-tag { color: #1f8f3a; font-weight: 600; }
  /* Mở từ danh sách chung: chỉ còn khung chat, giống hội thoại Zalo. */
  #wa-view.solo { padding: 0; overflow: hidden; display: flex; }
  #wa-view.solo .ov { max-width: none; margin: 0; flex: 1; display: flex; flex-direction: column; min-height: 0; }
  #wa-view.solo .hunt-head, #wa-view.solo #wa-connect, #wa-view.solo .wa-list { display: none !important; }
  #wa-view.solo .wa { margin: 0; height: auto; flex: 1; min-height: 0; grid-template-columns: minmax(0, 1fr); gap: 0; }
  #wa-view.solo .wa-pane { border: 0; border-radius: 0; }
  #wa-view.solo .wa-pane { display: flex !important; }
  /* Hồ sơ khách WhatsApp (phân loại, ghi chú AI, pháp nhân) — cột phải như Zalo. */
  .wa-side { display: none; border-left: 1px solid var(--hair); overflow-y: auto; min-height: 0; }
  #wa-view.solo .wa.has-side { grid-template-columns: minmax(0, 1fr) 320px; }
  #wa-view.solo .wa.has-side .wa-side { display: block; }
  #wa-party-btns { flex-wrap: wrap; gap: 6px; }
  #wa-party-btns button { white-space: nowrap; }
  #wa-prof { display: none; font-size: 13px; color: var(--ash); }
  #wa-view.solo .wa.has-side #wa-prof { display: inline-flex; }
  @media (min-width: 1101px) { #wa-view.solo .wa.has-side #wa-prof, #wa-side-close { display: none; } }
  @media (max-width: 1100px) {
    #wa-view.solo .wa.has-side { grid-template-columns: minmax(0, 1fr); }
    #wa-view.solo .wa.has-side .wa-side { display: none; }
    #wa-view.solo .wa.has-side.side-open .wa-pane { display: none !important; }
    #wa-view.solo .wa.has-side.side-open .wa-side { display: block; border-left: 0; }
  }
  #wa-view { flex: 1; overflow-y: auto; padding: 24px 16px; }
  .wa { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: 12px; margin-top: 16px; height: calc(100vh - 150px); min-height: 420px; }
  .wa-list, .wa-pane { border: 1px solid var(--hair); border-radius: var(--r); display: flex; flex-direction: column; min-height: 0; overflow: hidden; }
  .wa-list input { margin: 8px; }
  #wa-chats { list-style: none; margin: 0; padding: 0 4px 6px; overflow-y: auto; flex: 1; }
  #wa-chats li { display: flex; gap: 10px; align-items: center; padding: 8px; border-radius: var(--r); cursor: pointer; }
  #wa-chats li:hover { background: var(--veil); }
  #wa-chats li.on { background: var(--bubble); }
  #wa-chats li.empty { cursor: default; color: var(--hollow); }
  #wa-chats .t { flex: 1; min-width: 0; }
  #wa-chats .r1, #wa-chats .r2 { display: flex; gap: 6px; align-items: baseline; }
  #wa-chats .r1 b { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  #wa-chats .r2 span:first-child { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ash); font-size: 13px; }
  #wa-chats .tm { font-size: 12px; color: var(--hollow); flex: none; }
  .wa-n { background: #25a244; color: #fff; border-radius: 999px; font-size: 11px; padding: 0 6px; font-weight: 600; flex: none; }
  #wa-head { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-bottom: 1px solid var(--hair); min-height: 52px; }
  #wa-head .titles { flex: 1; min-width: 0; }
  #wa-head .name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #wa-head .sub { font-size: 12px; color: var(--hollow); }
  #wa-back { display: none; }
  #wa-msgs { flex: 1; overflow-y: auto; padding: 12px 16px; display: flex; flex-direction: column; }
  #wa-msgs .tm { font-size: 11px; color: var(--hollow); margin-top: 2px; }
  #wa-form { display: flex; gap: 8px; padding: 10px; border-top: 1px solid var(--hair); align-items: flex-end; }
  #wa-form textarea { flex: 1; resize: none; font: 400 14px/1.43 var(--font); border: 1px solid var(--hair); border-radius: var(--r); padding: 8px 10px; outline: none; background: var(--white); color: var(--ink); }
  #wa-note { font-size: 12px; color: var(--ash); padding: 0 12px 10px; }
  #wa-note:empty { display: none; }
  .wa-qr { display: flex; gap: 20px; align-items: flex-start; flex-wrap: wrap; margin-top: 16px; border: 1px solid var(--hair); border-radius: var(--r); padding: 16px; }
  .wa-qr img { width: 260px; height: 260px; background: #fff; border: 1px solid var(--hair); border-radius: 8px; }
  .wa-qr .copy { flex: 1; min-width: 220px; }
  .wa-qr ol { margin: 8px 0; padding-left: 20px; }
  @media (max-width: 700px) {
    .wa { grid-template-columns: minmax(0, 1fr); height: calc(100vh - 130px); }
    .wa.open .wa-list { display: none; }
    .wa:not(.open) .wa-pane { display: none; }
    #wa-back { display: inline-flex; }
  }
  .fn-stats { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; margin-top: 16px; }
  .fn-stat { border: 1px solid var(--hair); border-radius: 10px; padding: 10px 12px; }
  .fn-stat b { display: block; font-size: 20px; font-weight: 600; color: var(--ink); }
  .fn-stat span { font-size: 12px; color: var(--ash); }
  .fn-today { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px; margin-top: 16px; }
  .fn-today > div { border: 1px solid var(--hair); border-radius: 10px; padding: 10px 12px; }
  .fn-today h4 { margin: 0 0 4px; font-size: 12px; font-weight: 600; color: var(--ash); text-transform: uppercase; letter-spacing: .04em; }
  .fn-today b { font-size: 20px; font-weight: 600; color: var(--ink); }
  .fn-today p { margin: 2px 0 0; font-size: 12px; color: var(--ash); }
  .fn-today .warn { color: #b3260f; }
  .fn-today > div.main { grid-column: 1 / -1; border-color: var(--ink); display: flex; gap: 28px; align-items: flex-end; flex-wrap: wrap; }
  .fn-today .main h4 { flex-basis: 100%; color: var(--ink); }
  .fn-today .main .k b { font-size: 32px; line-height: 1; display: block; }
  .fn-today .main .k span { font-size: 12px; color: var(--ash); }
  .fn-days th.key, .fn-days td.key { background: rgba(0, 0, 0, .04); font-weight: 600; }
  .fn-days td.key i { background: rgba(244, 58, 28, .28); }
  .fn-days { margin-top: 20px; }
  .fn-days-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .fn-days-head h3 { margin: 0; }
  .fn-days .seg { display: inline-flex; border: 1px solid var(--hair); border-radius: 8px; overflow: hidden; }
  .fn-days .seg button { border: 0; background: none; padding: 5px 10px; font: inherit; font-size: 12px; color: var(--ash); cursor: pointer; }
  .fn-days .seg button.on { background: var(--ink); color: var(--white); }
  .g-accts { display: inline-flex; flex-wrap: wrap; border: 1px solid var(--hair); border-radius: 8px; overflow: hidden; margin-top: 8px; }
  .g-accts button { border: 0; background: none; padding: 5px 10px; font: inherit; font-size: 12px; color: var(--ash); cursor: pointer; }
  .g-accts button.on { background: var(--ink); color: var(--white); }
  .fn-days-wrap { overflow-x: auto; margin-top: 8px; border: 1px solid var(--hair); border-radius: 10px; }
  .fn-days table { border-collapse: collapse; width: 100%; min-width: 760px; font-size: 13px; font-variant-numeric: tabular-nums; }
  .fn-days th, .fn-days td { padding: 6px 10px; text-align: right; border-bottom: 1px solid var(--hair); white-space: nowrap; }
  .fn-days th { font-size: 11px; font-weight: 600; color: var(--ash); text-transform: uppercase; letter-spacing: .03em; }
  .fn-days th.grp { text-align: center; border-bottom: 0; padding-bottom: 0; }
  .fn-days td:first-child, .fn-days th:first-child { text-align: left; }
  .fn-days td.cell { position: relative; }
  .fn-days td.cell i { position: absolute; right: 0; top: 4px; bottom: 4px; background: rgba(244, 58, 28, .12); border-radius: 3px; z-index: 0; }
  .fn-days td.cell span { position: relative; z-index: 1; }
  .fn-days td.zero { color: var(--hollow); }
  .fn-days tr.sum td { font-weight: 600; background: rgba(0, 0, 0, .03); }
  .fn-days tr.wkend td:first-child { color: var(--ash); }
  .fn-days .warn { color: #b3260f; }
  .fn-need { margin-top: 20px; }
  .fn-need h3 { font-size: 14px; margin: 0 0 8px; }
  .fn-call { border-left: 3px solid var(--ink); padding: 8px 12px; margin-bottom: 8px; }
  .fn-call .who { font-weight: 600; }
  .fn-call .why { font-size: 13px; color: var(--ash); }
  .fn-board { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(200px, 1fr); gap: 10px; overflow-x: auto; margin-top: 24px; padding-bottom: 8px; }
  .fn-col { background: var(--paper, rgba(127,127,127,.06)); border-radius: 10px; padding: 10px; min-height: 120px; }
  .fn-col h4 { font-size: 12px; font-weight: 600; margin: 0 0 8px; display: flex; justify-content: space-between; color: var(--ash); }
  .fn-card { background: var(--white); border: 1px solid var(--hair); border-radius: 8px; padding: 8px 10px; margin-bottom: 6px; font-size: 13px; }
  .fn-card .n { font-weight: 500; }
  .fn-card .o, .fn-card .l { font-size: 12px; color: var(--ash); word-break: break-word; }
  .fn-card select { margin-top: 6px; width: 100%; font-size: 12px; }
  #mkt-view { flex: 1; overflow-y: auto; padding: 24px 16px; }
  #social-view { flex: 1; overflow-y: auto; padding: 24px 16px; }
  .so-run { border: 1px solid var(--hair); border-left: 3px solid var(--ink); border-radius: 10px; padding: 10px 12px; margin-top: 14px; font-size: 13px; }
  .so-card { border-top: 1px solid var(--hair); padding: 12px 0; font-size: 13px; }
  .so-card .n { font-weight: 600; }
  .so-card .c { color: var(--ash); font-size: 12px; margin: 2px 0 6px; white-space: pre-wrap; word-break: break-word; }
  .so-card textarea { width: 100%; min-height: 64px; font: inherit; font-size: 13px; padding: 8px; border: 1px solid var(--hair); border-radius: 8px; box-sizing: border-box; }
  .so-card .row { display: flex; gap: 8px; margin-top: 6px; align-items: center; flex-wrap: wrap; }
  .so-card .t { white-space: pre-wrap; word-break: break-word; }
  .so-tag { display: inline-block; font-size: 11px; border: 1px solid var(--hair); border-radius: 999px; padding: 0 7px; margin-right: 6px; color: var(--ash); }
  .so-log { display: grid; grid-template-columns: 110px 70px 1fr; gap: 10px; padding: 8px 0; border-top: 1px solid var(--hair); font-size: 12px; }
  .so-log .bad { color: #c0392b; }
  .so-cfg { font-size: 12px; color: var(--ash); margin-top: 6px; word-break: break-word; }
  button.so-paused { border-color: #c0392b; color: #c0392b; }
  button.so-go { padding: 9px 18px; font-weight: 600; border-radius: 999px; }
  .so-plan { border: 1px solid var(--hair); border-radius: 10px; padding: 12px 14px; margin-top: 12px; font-size: 13px; display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px 20px; }
  .so-plan h4 { margin: 0 0 6px; font-size: 12px; font-weight: 600; color: var(--ash); text-transform: uppercase; letter-spacing: .03em; }
  .so-plan ul { margin: 0; padding-left: 18px; }
  .so-plan li { margin: 2px 0; }
  .so-plan .wide { grid-column: 1 / -1; }
  .so-slot { display: inline-block; border: 1px solid var(--hair); border-radius: 999px; padding: 2px 10px; margin: 0 6px 4px 0; }
  .so-slot.ok { border-color: #2e8b57; color: #2e8b57; }
  .so-slot.err { border-color: #c0392b; color: #c0392b; }
  .so-chip { display: inline-block; border: 1px solid var(--hair); border-radius: 6px; padding: 1px 8px; margin: 0 4px 4px 0; font-size: 12px; }
  .so-chip.done { color: var(--ash); background: var(--mist); }
  .so-live { display: flex; gap: 10px; align-items: flex-start; }
  .so-live .conn-dot { margin-top: 6px; flex: none; }
  .so-live ol { margin: 6px 0 0; padding-left: 18px; font-size: 12px; color: var(--ash); }
  .so-pg { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; margin-bottom: 8px; font-size: 13px; }
  .so-pt { width: 100%; border-collapse: collapse; margin-top: 4px; }
  .so-pt th { font-weight: 500; color: var(--ash); font-size: 12px; text-align: right; padding: 3px 6px; border-bottom: 1px solid var(--hair); }
  .so-pt td { text-align: right; padding: 4px 6px; border-bottom: 1px solid var(--hair); font-variant-numeric: tabular-nums; }
  .so-pt th:first-child, .so-pt td.nm { text-align: left; max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .so-f { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 8px; }
  .so-f button.on { background: var(--ink); color: var(--white); }
  .so-opp { border: 1px solid var(--hair); border-radius: 10px; padding: 12px; margin-bottom: 10px; font-size: 13px; }
  .so-opp .h { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
  .so-opp .sc { font-weight: 700; border-radius: 6px; padding: 0 6px; border: 1px solid var(--hair); }
  .so-opp .sc.s4, .so-opp .sc.s5 { background: var(--ink); color: var(--white); border-color: var(--ink); }
  .so-opp .who { font-weight: 600; }
  .so-opp .m { color: var(--ash); font-size: 12px; }
  .so-opp .a { margin-top: 6px; }
  .so-opp .a b { font-weight: 600; }
  .so-opp details { margin-top: 6px; }
  .so-opp details div { white-space: pre-wrap; word-break: break-word; background: rgba(127,127,127,.06); border-radius: 8px; padding: 8px; margin-top: 4px; }
  .so-opp textarea { width: 100%; min-height: 40px; font: inherit; font-size: 13px; padding: 6px 8px; border: 1px solid var(--hair); border-radius: 8px; box-sizing: border-box; margin-top: 6px; }
  .so-opp .row { display: flex; gap: 8px; margin-top: 8px; flex-wrap: wrap; align-items: center; }
  .so-opp .row a { font-size: 12px; }
  .mk-h { font-size: 15px; margin: 28px 0 10px; }
  .mk-week { font-size: 12px; font-weight: 600; color: var(--ash); margin: 16px 0 6px; text-transform: uppercase; letter-spacing: .03em; }
  .mk-row { display: grid; grid-template-columns: 88px 120px 1fr 120px; gap: 10px; align-items: start; padding: 9px 0; border-top: 1px solid var(--hair); font-size: 13px; }
  .mk-row.today { background: rgba(127,127,127,.07); }
  .mk-row.late .mk-d { color: #c0392b; font-weight: 600; }
  .mk-row.done .mk-t { color: var(--ash); }
  .mk-d { color: var(--ash); }
  .mk-ch { display: inline-block; font-size: 12px; border: 1px solid var(--hair); border-radius: 999px; padding: 1px 8px; white-space: nowrap; }
  .mk-t b { font-weight: 500; }
  .mk-t .s { font-size: 12px; color: var(--ash); margin-top: 2px; word-break: break-word; }
  .mk-row select { width: 100%; font-size: 12px; }
  .mk-rhythm { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 8px; }
  .mk-rhythm div { border: 1px solid var(--hair); border-radius: 10px; padding: 8px 10px; font-size: 13px; }
  .mk-rhythm b { display: block; font-weight: 600; }
  .mk-rhythm span { font-size: 12px; color: var(--ash); }
  .mk-acc { display: grid; grid-template-columns: 1fr 120px; gap: 10px; padding: 9px 0; border-top: 1px solid var(--hair); font-size: 13px; }
  .mk-acc.xong .n { color: var(--ash); text-decoration: line-through; }
  .mk-acc .n { font-weight: 500; }
  .mk-acc .s { font-size: 12px; color: var(--ash); margin-top: 2px; }
  .mk-acc select { width: 100%; font-size: 12px; }
  @media (max-width: 640px) { .mk-row { grid-template-columns: 72px 1fr; } .mk-row .mk-c, .mk-row select { grid-column: 2; } }
  .mem-quick { display: flex; gap: 8px; align-items: flex-start; margin-top: 16px; }
  .mem-quick textarea { flex: 1; min-width: 0; }
  .mem-note-res { font-size: 13px; margin-top: 6px; }
  .mem-note-res:empty { display: none; }
  .mem-tools { display: flex; gap: 8px; flex-wrap: wrap; margin: 16px 0 12px; }
  .mem-tools .search { flex: 1; min-width: 200px; margin: 0; }
  .mem-card { cursor: pointer; }
  .mem-card:hover { background: var(--veil); }
  .mem-tl, .mem-ul { list-style: none; margin: 0; padding: 0; }
  .mem-ul li { padding: 4px 0; font-size: 14px; }
  .mem-ev { border-left: 2px solid var(--hair); padding: 6px 0 10px 12px; }
  .mem-ev-h { font-size: 14px; }
  .mem-ev .meta, .mem-detail .meta { font-size: 12px; color: var(--hollow); margin-top: 2px; }
  .mem-ev a, .mem-detail a, .mem-ul a { color: var(--ink); }
  .mem-ev .post { margin-top: 4px; white-space: pre-wrap; font-size: 13px; }
  .mem-form { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px; }
  .mem-f { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: var(--ash); }
  .mem-f.wide { grid-column: 1 / -1; }
  .mem-proj { margin-bottom: 10px; }
  .mem-proj > summary { cursor: pointer; padding: 8px 0; font-size: 15px; }
  .mem-sec { margin-top: 28px; }
  .mem-sec > h3 .meta { font-weight: 400; }
  .mem-go { cursor: pointer; }
  .mem-go:hover { border-color: rgba(0,0,0,.3); }
  .mem-note { background: var(--mist); border-radius: var(--r); padding: 10px 12px; margin: 12px 0 0; }
  .mem-edit { margin-top: 12px; }
  .mem-edit > summary { cursor: pointer; font-size: 13px; color: var(--ash); padding: 4px 0; }
  .mz-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 12px; }
  .mz-card { border: 1px solid var(--hair); border-radius: var(--r); padding: 14px; cursor: pointer; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
  .mz-card:hover { border-color: rgba(0,0,0,.35); }
  .mz-card.cold { background: var(--mist); }
  .mz-card.cold .mz-h b { color: var(--ash); }
  .mz-h { display: flex; justify-content: space-between; gap: 8px; font-size: 15px; }
  .mz-h b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mz-card .meta { font-size: 12px; color: var(--hollow); }
  .mz-last { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mz-ladder { display: flex; gap: 3px; }
  .mz-ladder i { flex: 1; height: 4px; border-radius: 2px; background: var(--edge); }
  .mz-ladder i.on { background: var(--ink); }
  .mz-dots { display: flex; gap: 4px; flex-wrap: wrap; align-items: center; min-height: 10px; }
  .mz-dots i, .mz-dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; border: 1.5px solid var(--hollow); background: transparent; }
  .mz-dots i.v, .mz-dot.v { background: var(--ink); border-color: var(--ink); }
  .mz-spark { display: flex; align-items: flex-end; gap: 3px; height: 24px; }
  .mz-spark i { flex: 1; max-width: 9px; background: var(--ink); border-radius: 1px; }
  .mem-ev input[type=checkbox] { width: auto; margin: 0 4px 0 0; vertical-align: -2px; }
  .mz-spark i.z { background: var(--edge); }
  .kpi .mz-spark { margin-top: 6px; height: 18px; }
  .mz-hero, .mp-hero { display: flex; gap: 14px; align-items: center; margin: 16px 0 12px; flex-wrap: wrap; }
  .mz-steps { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; margin: 8px 0 0; }
  .mz-steps div { display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--hollow); }
  .mz-steps i { height: 6px; border-radius: 3px; background: var(--edge); }
  .mz-steps .on i { background: var(--ink); }
  .mz-steps .cur span { color: var(--ink); font-weight: 600; }
  .mz-cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 0 24px; }
  .mp-group { margin-bottom: 14px; }
  .mp-gt { font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--ash); margin: 0 0 4px 10px; }
  .mp-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 2px 12px; }
  .mp-grid.one { grid-template-columns: 1fr; }
  .mp-row { display: flex; gap: 10px; align-items: center; padding: 8px 10px; border-radius: var(--r); cursor: pointer; min-width: 0; }
  .mp-row:hover { background: var(--veil); }
  .mp-row.cold .mp-n { color: var(--ash); font-weight: 400; }
  .mp-b { flex: 1; min-width: 0; }
  .mp-b .meta { font-size: 12px; color: var(--hollow); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mp-n { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mp-av { flex: none; width: 34px; height: 34px; border-radius: 50%; background: var(--ink); color: var(--white); font: 600 12px/34px var(--font); text-align: center; }
  .mp-av.p { background: var(--white); color: var(--hollow); border: 1px dashed var(--hollow); line-height: 32px; }
  .mp-av.big { width: 56px; height: 56px; font-size: 18px; line-height: 56px; }
  .mp-av.big.p { line-height: 54px; }
  .mp-act { display: flex; gap: 4px; flex: none; }
  .mp-act button { font-size: 12px; padding: 5px 8px; }
  .hunt-empty { padding: 28px; text-align: center; color: var(--hollow); border: 1px dashed var(--hair); border-radius: var(--r); }
  .brand .grow { flex: 1; }
  .nm-back { display: none; position: fixed; inset: 0; background: rgba(0,0,0,.45); z-index: 20; align-items: flex-start; justify-content: center; padding: 8vh 16px 16px; }
  .nm-back.open { display: flex; }
  .nm { background: var(--white); border-radius: var(--r); width: min(460px, 100%); max-height: 84vh; display: flex; flex-direction: column; box-shadow: 0 12px 40px rgba(0,0,0,.25); }
  .nm-head { display: flex; align-items: center; gap: 8px; padding: 12px 12px 8px 16px; font-weight: 600; }
  .nm-body { padding: 0 16px 16px; display: flex; flex-direction: column; gap: 10px; min-height: 0; }
  .nm-people { list-style: none; margin: 0; padding: 0; overflow-y: auto; max-height: 38vh; border: 1px solid var(--hair); border-radius: var(--r); }
  .nm-people li { display: flex; align-items: center; gap: 10px; padding: 8px 10px; cursor: pointer; border-bottom: 1px solid var(--veil); }
  .nm-people li:last-child { border-bottom: 0; }
  .nm-people li:hover, .nm-people li.on { background: var(--veil); }
  .nm-people .who { flex: 1; min-width: 0; }
  .nm-people .who b { display: block; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nm-people .who span { font-size: 12px; color: var(--ash); }
  .nm-people .empty { cursor: default; color: var(--ash); }
  .nm-to { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid var(--hair); border-radius: var(--r); }
  .nm-to .grow { flex: 1; min-width: 0; font-weight: 500; }
  .nm-err { color: #b42318; font-size: 13px; min-height: 1em; }
  .nm-actions { display: flex; gap: 8px; justify-content: flex-end; }
  /* Mail · Lịch */
  .gm { margin-top: 20px; }
  #g-mailcol { max-width: 760px; }
  .gcal { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 32px; align-items: start; }
  .mt { display: block; width: 100%; text-align: left; border: 0; border-bottom: 1px solid var(--hair); border-radius: 0; background: none; padding: 10px 4px; font-size: 14px; }
  .mt:hover { background: var(--veil); }
  .mt .top { display: flex; gap: 8px; align-items: baseline; }
  .mt .fr { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mt .at { font-size: 12px; color: var(--hollow); white-space: nowrap; }
  .mt .sj { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mt .sn { font-size: 13px; color: var(--hollow); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mt.unread .fr, .mt.unread .sj { font-weight: 600; }
  .mm { border: 1px solid var(--hair); border-radius: var(--r); padding: 10px 12px; margin-bottom: 10px; font-size: 14px; }
  .mm.me { background: var(--veil); }
  .mm .hd { font-size: 12px; color: var(--ash); margin-bottom: 6px; word-break: break-word; }
  .mm .bd { white-space: pre-wrap; word-break: break-word; line-height: 1.5; }
  .gform { display: grid; gap: 8px; margin-top: 8px; }
  .gform .row { flex-wrap: wrap; }
  a.btn { display: inline-flex; align-items: center; gap: 4px; font: 500 12px/1.2 var(--font); color: var(--ink); text-decoration: none; border: 1px solid var(--hair); background: var(--white); border-radius: 8px; padding: 4px 9px; }
  a.btn:hover { border-color: rgba(0,0,0,.25); }
  a.btn.dark { background: var(--ink); color: var(--white); border-color: var(--ink); }
  #g-calstats { margin: 4px 0 20px; }
  .tpl { border: 1px solid var(--hair); border-radius: var(--r); padding: 10px 12px; margin-bottom: 8px; font-size: 14px; }
  .tpl .top { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
  .tpl .top b { flex: 1; min-width: 0; }
  .tpl .sn { font-size: 13px; color: var(--hollow); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 2px; }
  .tpl-g { font-size: 12px; color: var(--ash); text-transform: uppercase; letter-spacing: .04em; margin: 16px 0 6px; }
  .cday { display: flex; gap: 14px; padding: 14px 0; border-top: 1px solid var(--hair); }
  .cday:first-child { border-top: 0; padding-top: 0; }
  .cdate { flex: 0 0 52px; text-align: center; border-radius: var(--r); padding: 6px 0; background: var(--mist); border: 1px solid var(--hair); align-self: flex-start; }
  .cdate .wd { display: block; font-size: 11px; font-weight: 600; color: var(--ash); }
  .cdate .dn { display: block; font-size: 22px; font-weight: 600; line-height: 1.15; }
  .cdate .mo { display: block; font-size: 11px; color: var(--hollow); }
  .cday.today .cdate { background: var(--ink); border-color: var(--ink); }
  .cday.today .cdate .wd, .cday.today .cdate .dn, .cday.today .cdate .mo { color: var(--white); }
  .cevs { flex: 1; min-width: 0; }
  .clabel { font-size: 12px; font-weight: 600; color: var(--ash); margin-bottom: 4px; }
  .ev { display: grid; grid-template-columns: 58px minmax(0, 1fr); gap: 4px 12px; align-items: start; padding: 10px 12px; margin-bottom: 6px; border: 1px solid var(--hair); border-radius: var(--r); background: var(--white); font-size: 14px; position: relative; }
  .ev::before { content: ''; position: absolute; left: -1px; top: 10px; bottom: 10px; width: 3px; border-radius: 3px; background: var(--edge); }
  .ev.now::before { background: #d92d20; }
  .ev.soon::before { background: #f79009; }
  .ev.past { opacity: .5; }
  .ev .tm { font-variant-numeric: tabular-nums; line-height: 1.35; }
  .ev .tm b { display: block; font-weight: 600; }
  .ev .tm span { font-size: 12px; color: var(--hollow); }
  .ev .tt { font-weight: 500; word-break: break-word; }
  .ev .sub { display: flex; align-items: center; gap: 4px; font-size: 12px; color: var(--hollow); margin-top: 2px; word-break: break-word; }
  .ev .sub .ic { flex: 0 0 auto; width: 13px; height: 13px; }
  .ev .tag { display: inline-block; font-size: 11px; font-weight: 600; border-radius: 999px; padding: 1px 8px; margin-top: 4px; margin-right: 4px; background: var(--veil); color: var(--ash); }
  .ev .tag.now { background: #fee4e2; color: #b42318; }
  .ev .tag.soon { background: #fef0c7; color: #b54708; }
  .ev .tag.ask { background: var(--ink); color: var(--white); }
  .ev .acts { grid-column: 2; display: flex; gap: 6px; flex-wrap: wrap; margin-top: 4px; }
  .ev .acts button { font-size: 12px; padding: 4px 9px; border-radius: 8px; }
  .cempty { font-size: 13px; color: var(--hollow); padding: 8px 0; }
  .calform { border: 1px solid var(--hair); border-radius: var(--r); padding: 16px; background: var(--mist); position: sticky; top: 16px; }
  .calform h3 { margin-bottom: 4px; }
  .calform label.f { display: grid; gap: 4px; font-size: 12px; font-weight: 600; color: var(--ash); }
  .calform label.chk { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--ink); cursor: pointer; }
  .calform label.chk input { width: auto; margin: 0; }
  .calform select { width: 100%; }
  .home .gbox { margin: 12px 0; padding: 12px; border: 1px solid var(--hair); border-radius: var(--r); font-size: 14px; }
  .home .gbox .row { margin-bottom: 8px; }
  .home .gbox .ev { margin: 0 0 6px; }
  @media (max-width: 600px) { .ev { grid-template-columns: 48px minmax(0, 1fr); } .cdate { flex-basis: 44px; } .cday { gap: 10px; } }
  @media (max-width: 860px) { .gcal { grid-template-columns: minmax(0, 1fr); } }
  @media (max-width: 700px) {
    .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
.conn-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;vertical-align:middle;background:#9ca3af}
.conn-dot.on{background:#16a34a;box-shadow:0 0 0 3px rgba(22,163,74,.18)}
.conn-dot.warn{background:#f59e0b;box-shadow:0 0 0 3px rgba(245,158,11,.2)}
.conn-dot.bad{background:#dc2626;box-shadow:0 0 0 3px rgba(220,38,38,.2)}
/* Tab Cuộc gọi */
#calls-view { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; background: var(--white); }
#calls-view[hidden] { display: none; }
.calls-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 14px 20px; border-bottom: 1px solid var(--hair); background: var(--mist); }
.calls-bar h2 { margin: 0; font-size: 17px; display: flex; align-items: center; gap: 8px; }
.calls-bar .grow { flex: 1; }
.calls-bar input { max-width: 240px; padding: 6px 10px; font-size: 13px; border: 1px solid var(--hair); border-radius: 8px; background: var(--white); }
.btn-rec { background: #d92d20; color: #fff; border: none; border-radius: 999px; padding: 7px 14px; font-size: 13px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
.btn-rec:hover { background: #b42318; }
.btn-rec.on { animation: rec-pulse 1.2s infinite; }
@keyframes rec-pulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(217,45,32,.45); } 50% { box-shadow: 0 0 0 7px rgba(217,45,32,0); } }
.calls-body { flex: 1; min-height: 0; display: grid; grid-template-columns: 320px minmax(0, 1fr); overflow: hidden; }
.calls-list { border-right: 1px solid var(--hair); overflow-y: auto; padding: 8px; }
.call-item { padding: 10px 12px; border-radius: 10px; cursor: pointer; border: 1px solid transparent; margin-bottom: 4px; }
.call-item:hover { background: var(--mist); }
.call-item.active { background: var(--veil); border-color: var(--edge); }
.call-item .ct { font-weight: 600; font-size: 13.5px; margin-bottom: 3px; word-break: break-word; }
.call-item .cm { font-size: 12px; color: var(--hollow); display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.call-pill { display: inline-block; font-size: 11px; font-weight: 600; padding: 1px 7px; border-radius: 999px; background: var(--veil); color: var(--ash); }
.call-pill.warn { background: #fef0c7; color: #b54708; }
.call-pill.ok { background: #dcfce7; color: #166534; }
.call-pill.bad { background: #fee4e2; color: #b42318; }
.call-pill.run { background: #dbeafe; color: #1d4ed8; }
.call-detail { overflow-y: auto; padding: 20px 24px 40px; }
.call-card { border: 1px solid var(--hair); border-radius: 12px; padding: 14px 16px; margin-bottom: 14px; background: var(--white); }
.call-card h4 { margin: 0 0 8px; font-size: 13.5px; color: var(--ash); text-transform: uppercase; letter-spacing: .03em; }
.act-card { border: 1px solid var(--edge); border-radius: 12px; padding: 14px; margin-bottom: 10px; background: var(--mist); }
.act-card.done { border-color: #bbf7d0; background: #f0fdf4; }
.act-card.skipped { opacity: .55; }
.act-head { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
.act-grid { display: grid; gap: 8px; }
.act-grid label { display: grid; gap: 3px; font-size: 12px; color: var(--ash); font-weight: 600; }
.act-grid input, .act-grid textarea { width: 100%; box-sizing: border-box; font: inherit; font-size: 13px; padding: 7px 9px; border: 1px solid var(--hair); border-radius: 8px; background: var(--white); color: var(--ink); }
.act-grid textarea { min-height: 76px; resize: vertical; }
.act-row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.act-row3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }
.act-btns { display: flex; gap: 8px; align-items: center; margin-top: 10px; flex-wrap: wrap; }
.call-tr { white-space: pre-wrap; font-size: 13px; line-height: 1.6; max-height: 360px; overflow-y: auto; padding: 12px; background: var(--mist); border-radius: 8px; border: 1px solid var(--hair); }
.call-tr .sp-me { font-weight: 700; color: #1d4ed8; }
.call-tr .sp-kh { font-weight: 700; color: #b42318; }
@media (max-width: 900px) { .calls-body { grid-template-columns: 1fr; } .calls-list { max-height: 220px; border-right: none; border-bottom: 1px solid var(--hair); } }
</style>
</head>
<body>
<div class="app" id="app">
  <aside id="list">
    <div class="brand"><i data-ic="chat"></i><span class="grow" id="brand-home" title="Màn hình chính: Trung tâm AI Agents & việc cần chú ý">Trợ lý khách</span><button class="icon" id="b-new" title="Tin nhắn mới: nhắn cho bạn bè Zalo hoặc một số điện thoại"><i data-ic="plus" data-sm></i></button></div>
    <div class="search"><i data-ic="search" data-sm></i><input id="search" placeholder="Tìm tên khách hoặc nội dung" autocomplete="off"></div>
    <div class="filters">
      <select id="f-acc" title="Lọc theo sale"><option value="">Tất cả tài khoản</option></select>
      <button class="toggle" id="f-wait" title="Khách nhắn mà chưa ai trả lời">Đang chờ</button>
      <button class="toggle" id="f-new" title="Mới thành bạn Zalo trong 7 ngày — kèm quen từ đâu">Mới kết bạn</button>
      <select id="f-party" title="Lọc theo loại"><option value="">Mọi loại</option><option value="agency">Agency</option><option value="brand">Brand</option><option value="ncc">Nhà cung cấp</option><option value="khac">Khác</option><option value="none">Chưa phân loại</option></select>
    </div>
    <div class="sec" id="list-title">Hội thoại</div>
    <ul id="threads"><li class="empty">Chưa có hội thoại nào.</li></ul>
    <div class="foot">
      <div class="nav-pop" id="nav-pop" hidden>
      <div class="grp">Tìm khách</div>
      <div class="navs">
        <button class="nav" id="b-hunt" title="Săn khách: tín hiệu từ web, tin tức, tuyển dụng"><i data-ic="target" data-sm></i><span class="lbl">Săn khách</span><span class="bad" id="hunt-hot" hidden></span></button>
        <button class="nav" id="b-funnel" title="Phễu: người anh tự tiếp cận"><i data-ic="funnel" data-sm></i><span class="lbl">Phễu</span></button>
        <button class="nav" id="b-fb"><i data-ic="fb" data-sm></i><span class="lbl" id="fb-sum">Facebook</span><span class="bad" id="fb-drafts" hidden></span></button>
        <button class="nav" id="b-li"><i data-ic="li" data-sm></i><span class="lbl" id="li-sum">LinkedIn</span><span class="bad" id="li-drafts" hidden></span></button>
      </div>
      <div class="grp">Công việc</div>
      <div class="navs">
        <button class="nav" id="b-wa" title="WhatsApp cá nhân: đọc và trả lời"><i data-ic="chat" data-sm></i><span class="lbl">WhatsApp</span><span class="bad" id="wa-unread" hidden></span></button>
        <button class="nav" id="b-calls" title="Ghi âm cuộc gọi trên Mac: tự gỡ băng, note & chạy lệnh"><i data-ic="mic" data-sm></i><span class="lbl">Cuộc gọi</span><span class="bad" id="calls-pending" hidden></span></button>
        <button class="nav" id="b-projects"><i data-ic="check" data-sm></i><span class="lbl" id="proj-sum">Dự án</span><span class="bad" id="proj-khan" hidden></span></button>
        <button class="nav" id="b-mail"><i data-ic="mail" data-sm></i><span class="lbl">Mail</span><span class="bad" id="mail-unread" hidden></span></button>
        <button class="nav" id="b-cal"><i data-ic="cal" data-sm></i><span class="lbl" id="cal-sum">Lịch</span><span class="bad" id="cal-invites" hidden></span></button>
        <button class="nav" id="b-mkt"><i data-ic="mega" data-sm></i><span class="lbl" id="mkt-sum">Marketing</span><span class="bad" id="mkt-late" hidden></span></button>
      </div>
      <div class="grp">Hệ thống</div>
      <div class="navs">
        <button class="nav" id="b-memory" title="Bộ nhớ chung: người, công ty, tiếp xúc"><i data-ic="book" data-sm></i><span class="lbl">Bộ nhớ chung</span></button>
      </div>
      </div>
      <div class="navs nav-bar">
        <button class="nav" id="b-navmenu" title="Các mục: Săn khách, Facebook, LinkedIn, Dự án, Mail, Lịch…" aria-expanded="false"><i data-ic="menu" data-sm></i><span class="lbl" id="nav-cur">Mục khác</span><span class="bad" id="nav-total" hidden></span><i data-ic="down" data-sm></i></button>
        <button class="nav" id="b-overview"><i data-ic="phone" data-sm></i><span class="lbl" id="acc-sum">Zalo</span></button>
      </div>
      <div class="meta-row" id="aiinfo"></div>
    </div>
  </aside>

  <main id="chat">
    <section id="overview" hidden>
      <div class="ov">
        <h2>Tổng quan hôm nay</h2>
        <p class="lead">Số liệu chat 1-1 từ 0 giờ hôm nay, trên mọi tài khoản sale.</p>
        <div class="kpis">
          <div class="kpi"><div class="v" id="k-conn">0/0</div><div class="l">sale đang kết nối</div></div>
          <div class="kpi"><div class="v" id="k-in">0</div><div class="l">tin khách gửi</div></div>
          <div class="kpi"><div class="v" id="k-new">0</div><div class="l">khách mới</div></div>
          <div class="kpi"><div class="v" id="k-wait">0</div><div class="l" id="k-wait-l">khách đang chờ</div></div>
        </div>

        <div id="qr-panel" hidden>
          <img id="qr" alt="Mã QR đăng nhập Zalo">
          <div class="copy">
            <div class="big" id="qr-title"></div>
            <div class="ash" id="qr-state"></div>
            <p class="muted">Đưa mã này cho sale. Sale mở Zalo trên điện thoại công ty, bấm biểu tượng quét mã ở thanh tìm kiếm rồi quét. Sau đó sale KHÔNG mở Zalo Web trên trình duyệt, nếu không cổng sẽ bị đá ra.</p>
            <button class="line" id="b-qr-close">Đóng</button>
          </div>
        </div>

        <h3>Tài khoản sale</h3>
        <div class="tbl">
          <table class="accts">
            <thead><tr>
              <th>Sale</th><th>Trạng thái</th><th>Zalo</th>
              <th class="num">Tin khách</th><th class="num">Tin sale</th><th class="num">Khách mới</th><th class="num">Đang chờ</th><th></th>
            </tr></thead>
            <tbody id="accts"><tr><td colspan="8" class="muted">Đang tải…</td></tr></tbody>
          </table>
        </div>
        <form class="addform" id="addform">
          <input id="new-label" placeholder="Tên sale (vd: Lan, nhóm HCM)" maxlength="80" required>
          <input id="new-phone" placeholder="SĐT công ty gắn với Zalo này" maxlength="20">
          <button class="solid" type="submit"><i data-ic="plus" data-sm></i>Thêm sale</button>
        </form>
        <h3 style="margin-top:32px">Chi phí AI <span class="muted" id="u-rate" style="font-weight:400"></span></h3>
        <div class="kpis" style="margin-top:8px">
          <div class="kpi"><div class="v" id="u-today">0đ</div><div class="l" id="u-today-l">hôm nay</div></div>
          <div class="kpi"><div class="v" id="u-week">0đ</div><div class="l" id="u-week-l">7 ngày</div></div>
          <div class="kpi"><div class="v" id="u-month">0đ</div><div class="l" id="u-month-l">tháng này</div></div>
          <div class="kpi"><div class="v" id="u-budget">—</div><div class="l" id="u-budget-l">trần mỗi ngày</div></div>
        </div>
        <div class="tbl"><table class="accts">
          <thead><tr><th>Tháng này, theo</th><th class="num">Lần gọi</th><th class="num">Token vào</th><th class="num">Token ra</th><th class="num">Đọc đệm</th><th class="num">Tiền</th></tr></thead>
          <tbody id="u-rows"><tr><td colspan="6" class="muted">Đang tải…</td></tr></tbody>
        </table></div>
        <p class="muted" style="margin-top:8px">Token ra đã gồm phần AI suy nghĩ. Tiền tính theo giá niêm yết của model đã trả lời; hoá đơn thật xem ở console.anthropic.com.</p>

        <p class="muted" style="margin-top:16px">Kênh không chính thức (zca-js), Zalo có thể khoá tài khoản. Mỗi tài khoản chỉ có một kết nối web. Lưu trữ một sale sẽ đăng xuất và ẩn khỏi inbox, nhưng giữ nguyên toàn bộ tin nhắn.</p>
      </div>
    </section>

    <section id="wa-view" hidden>
      <div class="ov">
        <div class="hunt-head">
          <div>
            <h2>WhatsApp</h2>
            <p class="lead" id="wa-sub">Đang tải…</p>
          </div>
          <div class="row" id="wa-acts"></div>
        </div>
        <div id="wa-connect" hidden></div>
        <div class="wa" id="wa-main">
          <div class="wa-list">
            <input id="wa-q" placeholder="Tìm tên, số hoặc nội dung" autocomplete="off">
            <ul id="wa-chats"></ul>
          </div>
          <div class="wa-pane">
            <div id="wa-head"><button class="icon" id="wa-back" title="Quay lại danh sách"><i data-ic="back" data-sm></i></button><div class="titles"><div class="name" id="wa-name">Chọn một hội thoại</div><div class="sub" id="wa-hsub"></div></div><button id="wa-prof" title="Phân loại, ghi chú AI, pháp nhân">Hồ sơ</button></div>
            <div id="wa-msgs"></div>
            <form id="wa-form" hidden>
              <button class="icon" type="button" id="b-wa-file" title="Gửi ảnh hoặc file (tối đa 25MB)"><i data-ic="clip"></i></button>
              <input type="file" id="wa-file" hidden>
              <textarea id="wa-text" rows="2" placeholder="Trả lời… (Enter để gửi, Shift+Enter xuống dòng)"></textarea>
              <button class="solid" type="submit" id="b-wa-send">Gửi</button>
            </form>
            <div id="wa-note"></div>
          </div>
          <aside class="wa-side" id="wa-side">
            <div class="sect" id="wa-party-sect">
              <h3>Phân loại <button id="wa-side-close" title="Quay lại khung chat">Đóng</button></h3>
              <div class="row" id="wa-party-btns"></div>
              <div class="row" style="margin-top:8px"><input id="wa-party-org" placeholder="Tên công ty (vd IMC Agency, Vinamilk)" style="flex:1;min-width:0"><button class="line" id="b-wa-party-org">Lưu</button></div>
              <div class="muted" style="font-size:12px;margin-top:6px">Ghi vào Bộ nhớ chung; lọc được ở danh sách hội thoại.</div>
            </div>
            <div class="sect">
              <h3>Ghi chú AI <button id="b-wa-notes"><i data-ic="refresh" data-sm></i>Cập nhật</button></h3>
              <div id="wa-ai" class="muted">Chưa có.</div>
            </div>
            <div class="sect">
              <h3>Pháp nhân</h3>
              <div id="wa-legal" class="muted"></div>
            </div>
            <div class="sect">
              <h3>Ghi chú của anh</h3>
              <textarea id="wa-manual" rows="5" placeholder="AI sẽ đọc ghi chú này khi cập nhật hồ sơ khách."></textarea>
              <div class="row" style="margin-top:8px;justify-content:space-between"><span class="muted" id="wa-manual-status"></span><button class="line" id="b-wa-manual">Lưu</button></div>
            </div>
            <div class="sect muted" id="wa-side-id" style="font-size:12px"></div>
          </aside>
        </div>
      </div>
    </section>

    <section id="memory-view" hidden>
      <div class="ov">
        <div class="hunt-head">
          <div>
            <h2>Bộ nhớ chung</h2>
            <p class="lead" id="mem-sub">Đang tải…</p>
          </div>
          <div class="row">
            <button class="line" id="b-mem-refresh">Tải lại</button>
            <button class="line" id="b-mem-import" title="Lấy người chat 1-1 trên Zalo, thành viên nhóm dự án, công ty đã liên hệ bên Săn khách">Nạp từ app</button>
          </div>
        </div>
        <div class="mem-quick">
          <textarea id="mem-note" rows="2" placeholder="Ghi nhanh sau mỗi lần gặp, gọi, nhắn — vd: gặp anh Đam Ureka ổn, đang làm Durex, 09/10 gửi báo giá (Ctrl/⌘+Enter để ghi)"></textarea>
          <button class="solid" id="b-mem-note">Ghi</button>
        </div>
        <div class="mem-note-res muted" id="mem-note-res"></div>
        <div class="mem-tools">
          <div class="search"><i data-ic="search" data-sm></i><input id="mem-q" placeholder="Tìm tên, công ty, email, SĐT, ghi chú, nội dung tiếp xúc" autocomplete="off"></div>
        </div>
        <div class="tabs" id="mem-tabs"></div>
        <div id="mem-list"></div>
      </div>
    </section>

    <section id="funnel-view" hidden>
      <div class="ov">
        <div class="hunt-head">
          <div>
            <h2>Phễu của anh</h2>
            <p class="lead" id="fn-sub">Đang tải…</p>
          </div>
          <div class="row"><button class="line" id="b-fn-refresh">Tải lại</button></div>
        </div>
        <div class="fn-today" id="fn-today"></div>
        <div class="fn-need" id="fn-need"></div>
        <div class="fn-days">
          <div class="fn-days-head"><h3>Theo ngày</h3>
            <div class="seg" id="fn-days-n"><button data-n="7">7 ngày</button><button data-n="14" class="on">14 ngày</button><button data-n="30">30 ngày</button></div>
          </div>
          <div class="fn-days-wrap" id="fn-days"></div>
        </div>
        <div class="fn-stats" id="fn-stats"></div>
        <div class="fn-board" id="fn-board"></div>
      </div>
    </section>

    <section id="social-view" hidden>
      <div class="ov">
        <div class="hunt-head">
          <div>
            <h2 id="so-title">Facebook</h2>
            <p class="lead" id="so-sub">Đang tải…</p>
          </div>
          <div class="row">
            <button class="solid so-go" id="b-so-run">▶&nbsp; Chạy ngay</button>
            <button class="line" id="b-so-auto">Tự chạy</button>
            <button class="line" id="b-so-refresh">Tải lại</button>
          </div>
        </div>
        <div id="so-running"></div>
        <div id="so-plan"></div>
        <div class="fn-stats" id="so-stats"></div>
        <div class="so-f" id="so-sec" style="margin-top:14px"></div>
        <div id="so-opps-box">
          <h3 class="mk-h">Cơ hội</h3>
          <p class="lead">AI đọc group, chấm điểm và đề xuất cách vào. Anh đọc lại rồi quyết: Hunt (ghi vào Bộ nhớ chung để theo), Để sau, hay Bỏ.</p>
          <div class="so-f" id="so-f"></div>
          <div id="so-opps"></div>
        </div>
        <div id="so-leads-box">
          <h3 class="mk-h">Agency trong bình luận</h3>
          <p class="lead">Dưới bài "tìm agency / tìm NCC" toàn agency và NCC sự kiện vào chào, để lại SĐT Zalo. Mỗi lượt AI đọc bình luận vài bài (chỉ đọc) và ghi từng người ở đây; agency còn được lượt LinkedIn tìm người BD của họ. Anh kết bạn Zalo người nào thấy hợp.</p>
          <div class="row"><input id="so-farm-url" placeholder="Dán link bài FB muốn thu bình luận (có /posts/ hoặc /permalink/)" style="flex:1;min-width:220px"><button class="line" id="b-so-farm">Thu ở lượt tới</button></div>
          <div class="so-f" id="so-lf"></div>
          <div id="so-leads"></div>
        </div>
        <h3 class="mk-h">Chỗ nào đang hiệu quả</h3>
        <div id="so-perf"></div>
        <h3 class="mk-h" id="so-q-h">Chờ anh duyệt</h3>
        <p class="lead">AI chỉ soạn nháp. Anh sửa chữ nếu cần rồi bấm Duyệt; lượt chạy kế tiếp mới gửi, đúng nguyên văn, trong trần mỗi ngày.</p>
        <div id="so-q-bulk"></div>
        <div id="so-queue"></div>
        <h3 class="mk-h">Đã gửi / kết quả 7 ngày</h3>
        <div id="so-done"></div>
        <h3 class="mk-h">AI đã học</h3>
        <p class="lead">Cuối mỗi lượt AI ghi lại cách làm cho nhanh, đúng hơn; chỗ anh sửa nháp cũng được nhớ để lượt sau viết theo. Lượt sau đọc hết trước khi làm. Điều nào sai thì bấm Tắt.</p>
        <div id="so-lessons"></div>
        <h3 class="mk-h">Các lượt chạy</h3>
        <div id="so-runs"></div>
        <div class="so-cfg" id="so-cfg"></div>
      </div>
    </section>

    <section id="mkt-view" hidden>
      <div class="ov">
        <div class="hunt-head">
          <div>
            <h2>Marketing</h2>
            <p class="lead" id="mk-sub">Đang tải…</p>
          </div>
          <div class="row"><button class="line" id="b-mk-refresh">Tải lại</button></div>
        </div>
        <div class="fn-stats" id="mk-stats"></div>
        <h3 class="mk-h">Lịch đăng</h3>
        <div id="mk-posts"></div>
        <h3 class="mk-h">Nhịp mỗi tuần</h3>
        <div class="mk-rhythm" id="mk-rhythm"></div>
        <h3 class="mk-h">Tài khoản cần có để lên SEO, web</h3>
        <p class="lead">Tài khoản phải do anh hoặc team tự tạo và đăng nhập. Claude soạn nội dung, hướng dẫn từng bước và cập nhật trạng thái ở đây.</p>
        <div id="mk-accs"></div>
      </div>
    </section>

    <section id="hunt-view" hidden>
      <div class="ov">
        <div class="hunt-head">
          <div>
            <h2>Săn khách</h2>
            <p class="lead" id="hunt-sub">Đang tải…</p>
          </div>
          <div class="row">
            <button class="solid" id="b-scan-jobs">Quét tuyển dụng ngay</button>
            <button class="line" id="b-scan-fb">Đọc group Facebook</button>
          </div>
        </div>
        <div class="srcs" id="hunt-srcs"></div>
        <div id="hunt-note"></div>
        <div class="tabs" id="hunt-tabs"></div>
        <div id="hunt-list"></div>
      </div>
    </section>

    <section id="mail-view" hidden>
      <div class="ov">
        <div class="hunt-head">
          <div>
            <h2 id="g-title">Mail</h2>
            <p class="lead" id="g-sub">Đang tải…</p>
            <div class="g-accts" id="g-accts" hidden></div>
          </div>
          <div class="row" id="g-acts" hidden>
            <button class="solid" id="b-g-compose"><i data-ic="plus" data-sm></i>Viết thư</button>
            <button class="line" id="b-g-tpl" title="Những thư hay gửi lại — chọn là điền sẵn">Thư mẫu</button>
            <button class="line" id="b-g-sync"><i data-ic="refresh" data-sm></i>Đọc lại</button>
            <button class="line" id="b-g-add" title="Nối thêm một tài khoản Google khác (vd sales@congty.com)"><i data-ic="plus" data-sm></i>Tài khoản</button>
            <button class="line" id="b-g-off" title="Ngắt kết nối và thu hồi quyền của cổng trên Google">Ngắt kết nối</button>
          </div>
        </div>
        <div id="g-setup" hidden></div>
        <div class="gm" id="g-main" hidden>
          <div id="g-mailcol">
            <div id="g-compose" hidden>
              <h3>Thư mới</h3>
              <div class="gform">
                <select id="gc-tpl"><option value="">Dùng thư mẫu… (không bắt buộc)</option></select>
                <input id="gc-to" placeholder="Gửi tới (email, cách nhau dấu phẩy)">
                <input id="gc-cc" placeholder="Cc (không bắt buộc)">
                <input id="gc-subj" placeholder="Tiêu đề">
                <textarea id="gc-body" rows="8" placeholder="Nội dung"></textarea>
                <div class="row"><button class="solid" id="b-gc-send">Gửi</button><button class="line" id="b-gc-cancel">Huỷ</button>
                  <label class="muted" style="font-size:13px"><input type="checkbox" id="gc-save"> Lưu làm thư mẫu</label><span class="muted" id="gc-msg" style="font-size:13px"></span></div>
                <p class="muted" style="font-size:12px;margin:0">Trong mẫu viết {ten}, {cong_ty}, {chuc_danh} — tự thay theo người nhận có trong Bộ nhớ chung. Thư gửi đi được ghi vào dòng thời gian của người nhận.</p>
              </div>
            </div>
            <div id="g-reader" hidden></div>
            <div id="g-tpls" hidden></div>
            <div id="g-inbox"><h3 id="g-inbox-h">Hộp thư đến</h3><div class="row" style="margin-bottom:10px"><input id="g-q" placeholder="Tìm thư cũ — tên, công ty, hoặc from:abc@x.com before:2026/09/01" style="flex:1"><button class="line" id="b-g-q">Tìm</button></div><div id="g-threads"></div></div>
          </div>
          <div id="g-calcol">
            <div class="kpis" id="g-calstats"></div>
            <div class="gcal">
              <div id="g-events"></div>
              <div class="calform">
                <h3>Thêm lịch</h3>
                <div class="gform">
                  <label class="f">Việc gì<input id="ge-title" placeholder="vd: Gặp anh Nam bên ABC"></label>
                  <div class="row">
                    <label class="f" style="flex:1;min-width:130px">Ngày<input id="ge-date" type="date"></label>
                    <label class="f" style="flex:1;min-width:100px" title="Bỏ trống = cả ngày">Giờ<input id="ge-time" type="time"></label>
                  </div>
                  <label class="f">Thời lượng<select id="ge-min"><option value="30">30 phút</option><option value="60" selected>1 giờ</option><option value="90">1,5 giờ</option><option value="120">2 giờ</option><option value="240">Nửa ngày</option></select></label>
                  <label class="f">Địa điểm<input id="ge-loc" placeholder="Không bắt buộc"></label>
                  <label class="f">Mời ai<input id="ge-who" placeholder="Email, cách nhau dấu phẩy — Google gửi thư mời"></label>
                  <label class="chk"><input type="checkbox" id="ge-meet">Tạo link Google Meet</label>
                  <div class="row"><button class="solid" id="b-ge-add">Thêm vào lịch</button><span class="muted" id="ge-msg"></span></div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section id="projects-view" hidden>
      <div class="ov">
        <div class="sites">
          <div class="row" style="justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap">
            <div><h2>Tìm mặt bằng · Chung cư &amp; Tòa nhà</h2>
            <p class="lead">Đầu vào của doanh nghiệp: chưa có điểm đặt máy thì không có gì bán cho nhãn hàng. Theo dõi riêng Chung cư / Tòa nhà VP (BQL, BQT) và TTTM / rạp / cửa hàng. Bấm vào dòng để ghi cuộc gọi, đổi bước, giá, việc tiếp.</p></div>
            <button class="solid" id="b-site-add"><i data-ic="plus" data-sm></i>Thêm điểm</button>
          </div>
          <div class="site-goals" id="site-goals"></div>
          <div class="goal-legend" id="goal-legend"></div>
          <div class="site-kinds" id="site-kinds"></div>
          <div class="site-stages" id="site-stages"></div>
          <div class="tbl"><table class="accts site-tbl">
            <thead><tr><th>Điểm</th><th>Đầu mối</th><th>Bước</th><th>Giá đã nghe</th><th>Việc tiếp · hạn</th></tr></thead>
            <tbody id="site-body"><tr><td colspan="5" class="muted">Đang tải…</td></tr></tbody>
          </table></div>
        </div>
        <details class="proj-rest" id="proj-rest">
        <summary><h2>Dự án khách · việc theo người</h2><span class="muted" id="proj-rest-sum"></span></summary>
        <p class="lead">Mỗi nhóm Zalo được bật theo dõi là một dự án. AI đọc nhóm và ghi lại ai nhận việc gì, hạn khi nào, đã xong chưa.</p>
        <div class="rep" id="rep">
          <div class="row"><b>Báo cáo công việc</b><span class="row" style="gap:6px"><select id="rep-pick" title="Báo cáo trước"></select><button class="line" id="b-rep-run">Tạo báo cáo ngay</button></span></div>
          <div class="muted" id="rep-info" style="margin-top:6px">Đang tải…</div>
          <div id="rep-body"></div>
        </div>
        <div class="kpis">
          <div class="kpi"><div class="v" id="pk-proj">0</div><div class="l">dự án đang theo dõi</div></div>
          <div class="kpi"><div class="v" id="pk-open">0</div><div class="l">việc đang mở</div></div>
          <div class="kpi"><div class="v" id="pk-late">0</div><div class="l">việc trễ hạn</div></div>
          <div class="kpi"><div class="v" id="pk-stuck">0</div><div class="l">dự án chậm / vướng</div></div>
        </div>
        <div id="proj-cards" class="proj-cards"></div>
        <div class="digest">
          <div class="row"><b>Bản tin buổi sáng</b><span class="row" style="gap:6px"><button class="line" id="b-digest-view">Xem bản tin</button><button class="solid" id="b-digest-send">Gửi về Zalo ngay</button></span></div>
          <div class="muted" id="digest-info" style="margin-top:6px">Việc trễ, việc tới hạn, dự án đang vướng, ghép từ sổ việc. Không gọi AI.</div>
          <pre class="plaintext" id="digest-text" hidden></pre>
        </div>
        <h3>Việc theo người</h3>
        <div class="filters" style="margin:0 0 12px">
          <select id="pf-owner" title="Lọc theo người"></select>
          <select id="pf-proj" title="Lọc theo dự án"></select>
          <button class="toggle" id="pf-all" title="Hiện cả việc đã xong / đã bỏ trong 14 ngày qua">Cả việc đã xong</button>
        </div>
        <div id="proj-owners"><p class="muted">Đang tải…</p></div>
        <h3 style="margin-top:28px">Danh bạ dự án</h3>
        <p class="muted" style="margin:0 0 10px">Mọi người trong các nhóm dự án: vai trò, công ty, số liên lạc, và sale nào đã là bạn Zalo của họ để nhắn riêng.</p>
        <div class="search" style="margin:0 0 10px"><i data-ic="search" data-sm></i><input id="dir-q" placeholder="Tìm tên, công ty, vai trò, SĐT, dự án" autocomplete="off"></div>
        <div class="tbl"><table class="accts dir">
          <thead><tr><th>Tên</th><th>Bên · vai trò · công ty</th><th>Liên lạc</th><th>Nhắn qua Zalo của</th><th>Dự án</th></tr></thead>
          <tbody id="dir-body"><tr><td colspan="5" class="muted">Đang tải…</td></tr></tbody>
        </table></div>
        </details>
      </div>
    </section>

    <section id="calls-view" hidden>
      <div class="calls-bar">
        <h2>🎙️ Cuộc gọi</h2>
        <span class="call-pill" id="calls-health">Đang kiểm tra…</span>
        <div class="grow"></div>
        <input id="call-hint" placeholder="Tên khách / công ty (tuỳ chọn)" maxlength="100">
        <button class="btn-rec" id="b-call-rec" title="Ghi âm 2 chiều trên Mac (⌥⌘R)">● Ghi cuộc gọi</button>
        <button class="line" id="b-call-upload" title="Tải file ghi âm (.m4a, .mp3, .wav)">Tải file audio</button>
        <input type="file" id="call-file" accept="audio/*" hidden>
        <button class="line" id="b-call-text" title="Dán nội dung cuộc gọi để AI tự note & tách lệnh">Dán chữ</button>
      </div>
      <div class="calls-body">
        <div class="calls-list" id="calls-list"><div class="hunt-empty">Chưa có cuộc gọi nào.</div></div>
        <div class="call-detail" id="call-detail"><div class="hunt-empty">Bấm <b>● Ghi cuộc gọi</b> (hoặc phím tắt <b>⌥⌘R</b> trên thanh menu Trợ lý) khi bắt đầu gọi Zalo trên Mac. Cúp máy bấm dừng là tự gỡ băng, note Bộ nhớ chung và tách sẵn lệnh chờ bạn bấm duyệt.</div></div>
      </div>
    </section>

    <div id="chat-head" hidden>
      <button class="icon" id="back" title="Quay lại"><i data-ic="back"></i></button>
      <span class="av" id="c-avatar"></span>
      <div class="titles"><div class="name" id="c-name"></div><div class="sub" id="c-sub"></div></div>
      <span class="chip inv" id="c-human" hidden>AI cần người</span>
      <label class="switch" id="c-auto-wrap" hidden><input type="checkbox" id="c-auto"><span id="auto-label">AI tự trả lời</span></label>
      <button class="icon" id="b-notes-toggle" title="Hồ sơ và ghi chú"><i data-ic="panel"></i></button>
    </div>
    <div id="msgs"><div class="welcome"><h2>Chọn một hội thoại</h2><p>Tin của mọi sale hiện ở cột bên trái. Hồ sơ khách và ghi chú AI ở cột bên phải.</p></div></div>
    <div id="composer" hidden>
      <div class="compose">
        <div id="suggestion"></div>
        <div class="emo-pop" id="emo-pop" hidden></div>
        <div id="img-preview" hidden><img id="img-thumb" alt=""><span id="file-ic" hidden></span><span class="grow" id="img-info"></span><button class="icon" id="b-img-clear" title="Bỏ ảnh / file"><i data-ic="close"></i></button></div>
        <div class="box">
          <button class="icon" id="b-img" title="Gửi ảnh hoặc file (hoặc kéo thả vào đây, dán ảnh bằng Cmd+V)"><i data-ic="clip"></i></button>
          <input type="file" id="img-file" hidden>
          <button class="icon" id="b-emoji" title="Chèn biểu tượng cảm xúc" style="font-size:18px;line-height:1">😊</button>
          <textarea id="text" rows="1" placeholder="Nhập tin nhắn (gửi dưới tên sale này)"></textarea>
          <button class="icon" id="b-suggest" title="AI soạn nháp, bạn duyệt rồi mới gửi"><i data-ic="spark"></i></button>
          <button class="solid" id="b-send" title="Gửi"><i data-ic="up" data-sm></i></button>
        </div>
        <div class="hint"><span id="send-err"></span><span>Enter để gửi · Shift+Enter xuống dòng · Cmd+V dán ảnh · kéo thả file</span></div>
      </div>
    </div>
    <div id="readonly" hidden style="padding:0 16px 12px"><div class="readonly">Chế độ chỉ xem (INBOX_SEND=false). Bỏ dòng đó trong .env để gửi tin từ đây.</div></div>
  </main>

  <div class="nm-back" id="nm-back">
    <div class="nm" role="dialog" aria-label="Tin nhắn mới">
      <div class="nm-head"><span class="grow" style="flex:1">Tin nhắn mới</span><button class="icon" id="nm-close" title="Đóng"><i data-ic="close" data-sm></i></button></div>
      <div class="nm-body">
        <select id="nm-acc" title="Gửi từ tài khoản"></select>
        <div id="nm-pick">
          <input id="nm-q" placeholder="Tìm bạn bè theo tên, hoặc gõ số điện thoại" autocomplete="off">
          <ul class="nm-people" id="nm-people" style="margin-top:8px"></ul>
        </div>
        <div class="nm-to" id="nm-to" hidden><span id="nm-av"></span><span class="grow" id="nm-name"></span><button class="line" id="nm-change">Đổi</button></div>
        <textarea id="nm-text" rows="4" placeholder="Nội dung tin nhắn" hidden></textarea>
        <div class="nm-err" id="nm-err"></div>
        <div class="nm-actions"><button class="solid" id="nm-send" hidden>Gửi</button></div>
      </div>
    </div>
  </div>
  <div class="nm-back" id="fw-back">
    <div class="nm" role="dialog" aria-label="Chuyển tiếp">
      <div class="nm-head"><span class="grow" style="flex:1">Chuyển tiếp</span><button class="icon" id="fw-close" title="Đóng"><i data-ic="close" data-sm></i></button></div>
      <div class="nm-body">
        <div class="fw-prev" id="fw-prev"></div>
        <input id="fw-q" placeholder="Tìm hội thoại hoặc nhóm" autocomplete="off">
        <ul class="nm-people fw-list" id="fw-list"></ul>
        <div class="nm-err" id="fw-err"></div>
        <div class="nm-actions"><button class="solid" id="fw-send" disabled>Gửi</button></div>
      </div>
    </div>
  </div>
  <div class="scrim" id="scrim"></div>
  <aside id="side">
    <div class="side-head"><span class="grow" id="side-title">Hồ sơ khách</span><button class="icon" id="b-side-close" title="Đóng"><i data-ic="close" data-sm></i></button></div>
    <div class="muted" id="side-empty">Mở một hội thoại để xem hồ sơ và ghi chú.</div>
    <div id="side-body" hidden>
      <div class="warn" id="human-box" hidden>
        <b>AI cần người trả lời</b>
        <div id="human-reason"></div>
        <button id="b-clear-human">Đã xử lý, cho AI chạy lại</button>
      </div>
      <div class="sect" id="contact-card" hidden>
        <div class="profile"><span class="av lg" id="p-avatar"></span><div><div class="nm" id="p-name"></div><div class="muted" id="p-zname"></div></div></div>
        <dl id="p-fields"></dl>
      </div>
      <div class="sect" id="party-sect" hidden>
        <h3>Phân loại</h3>
        <div class="row" id="party-btns"></div>
        <div class="row" style="margin-top:8px"><input id="party-org" placeholder="Tên công ty (vd IMC Agency, Vinamilk)" style="flex:1"><button class="line" id="b-party-org">Lưu</button></div>
        <div class="muted" style="font-size:12px;margin-top:6px">Ghi vào Bộ nhớ chung; lọc được ở danh sách hội thoại.</div>
      </div>
      <div class="sect" id="proj-sect" hidden>
        <div id="proj-off">
          <h3>Bộ nhớ dự án</h3>
          <p class="muted" style="margin:0 0 10px">Bật để AI đọc nhóm này và ghi lại ai nhận việc gì, hạn khi nào, đã xong chưa, nhóm đã chốt gì. Chỉ nhóm được bật mới bị đọc.</p>
          <button class="solid" id="b-proj-on">Theo dõi nhóm này như một dự án</button>
        </div>
        <div id="proj-on" hidden>
          <h3><span class="row">Dự án <span class="health" id="proj-health"></span></span><button id="b-proj-refresh"><i data-ic="refresh" data-sm></i>Cập nhật</button></h3>
          <div id="proj-summary" style="color:var(--ink);font-size:13px"></div>
          <div id="proj-risks"></div>
          <div class="muted" id="proj-meta" style="margin-top:8px"></div>
        </div>
      </div>
      <div class="sect" id="deal-sect" hidden>
        <h3>Deal TryOh <button id="b-deal-refresh" title="Đọc lại deal từ TryOh bằng quyền của bạn"><i data-ic="refresh" data-sm></i>Đọc lại</button></h3>
        <div id="deal-linked"></div>
        <div id="deal-sugg"></div>
        <div class="row" style="margin-top:8px"><select id="deal-pick" style="flex:1;min-width:0"></select><button id="b-deal-link">Gắn</button></div>
        <div class="muted" id="deal-meta" style="margin-top:8px"></div>
      </div>
      <div class="sect" id="legal-sect">
        <h3>Pháp nhân <button id="b-legal-scan" title="Quét lại các tin có tên công ty / MST chưa xét"><i data-ic="refresh" data-sm></i>Quét</button></h3>
        <div id="legal-body"></div>
      </div>
      <div class="sect" id="proj-tasks-sect" hidden>
        <h3>Việc theo người <span class="row" style="gap:0"><button id="b-remind" title="Soạn tin nhắc việc trễ / sắp tới hạn, bạn duyệt rồi mới gửi vào nhóm">Nhắc việc</button><button id="b-proj-add"><i data-ic="plus" data-sm></i>Thêm</button></span></h3>
        <div id="remind-box" hidden style="margin-bottom:12px">
          <textarea id="remind-text" rows="6"></textarea>
          <div class="row">
            <select id="remind-from" title="Gửi dưới tên sale nào"></select>
            <span class="row" style="gap:6px"><button id="b-remind-close">Đóng</button><button class="line" id="b-remind-copy">Sao chép</button><button class="solid" id="b-remind-send">Gửi vào nhóm</button></span>
          </div>
          <div class="muted" id="remind-status" style="margin-top:6px"></div>
        </div>
        <div id="proj-tasks"></div>
      </div>
      <div class="sect" id="proj-mem-sect" hidden>
        <h3>Người trong dự án <span class="row" style="gap:0"><button id="b-mem-sync" title="Lấy lại danh sách thành viên từ Zalo"><i data-ic="refresh" data-sm></i></button><button id="b-mem-add"><i data-ic="plus" data-sm></i>Thêm</button></span></h3>
        <div id="proj-members"></div>
      </div>
      <div class="sect" id="proj-log-sect" hidden>
        <h3>Nhật ký <button id="b-log-more">Xem hết</button></h3>
        <div id="proj-log" class="clip"></div>
      </div>
      <div class="sect" id="proj-dec-sect" hidden>
        <h3>Đã chốt</h3>
        <div id="proj-decisions"></div>
      </div>
      <div class="sect" id="proj-note-sect" hidden>
        <h3>Ghi chú dự án của quản lý</h3>
        <textarea id="proj-manual" rows="4" placeholder="Bối cảnh AI cần biết: khách là ai, giá trị hợp đồng, ai phụ trách chính…"></textarea>
        <div class="row" style="margin-top:8px;justify-content:space-between">
          <button id="b-proj-off" style="color:var(--hollow);font-size:13px">Ngừng theo dõi</button>
          <span class="row"><span class="muted" id="proj-manual-status"></span><button class="line" id="b-proj-save">Lưu</button></span>
        </div>
      </div>
      <div class="sect" id="notes-sect">
        <h3>Ghi chú AI <button id="b-refresh-notes"><i data-ic="refresh" data-sm></i>Cập nhật</button></h3>
        <div id="ai-notes" class="muted">Chưa có.</div>
      </div>
      <div class="sect" id="rel-sect">
        <h3>Quan hệ cá nhân <span class="row" style="gap:12px"><button id="b-rel-refresh" hidden><i data-ic="refresh" data-sm></i>Cập nhật</button><button id="b-rel-star">☆ Gắn sao</button></span></h3>
        <div id="rel-body" class="muted"></div>
      </div>
      <div class="sect" id="manual-sect">
        <h3>Ghi chú của quản lý</h3>
        <textarea id="manual" rows="6" placeholder="AI sẽ đọc ghi chú này khi soạn trả lời."></textarea>
        <div class="row" style="margin-top:8px;justify-content:space-between">
          <span class="muted" id="manual-status"></span>
          <button class="line" id="b-save-manual">Lưu</button>
        </div>
      </div>
      <div id="thread-id"></div>
    </div>
  </aside>
</div>

<script>
var LABEL = {
  starting: 'Đang khởi động…', logged_out: 'Chưa đăng nhập', awaiting_qr: 'Đang chờ quét mã QR',
  scanned: 'Đã quét, chờ xác nhận', connected: 'Đang kết nối',
  kicked: 'Bị phiên khác đá ra', error: 'Lỗi'
};
var SENTIMENT = { tich_cuc: 'tích cực', trung_lap: 'trung lập', tieu_cuc: 'tiêu cực' };

// Icon nét mảnh, một màu (màu chữ hiện tại).
var ICONS = {
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-9 8"/>',
  file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>',
  clip: '<path d="m21 11-8.6 8.6a5 5 0 0 1-7-7l8.5-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.3-2.4l7.9-7.9"/>',
  link: '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  pin: '<path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  fwd: '<path d="M15 5l6 6-6 6"/><path d="M21 11H10a6 6 0 0 0-6 6v2"/>',
  check: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12 3 3 5-6"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  funnel: '<path d="M3 4h18l-7 8.5V19l-4 2v-8.5z"/>',
  fb: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M15.5 8H14a2 2 0 0 0-2 2v11M9.5 13h5"/>',
  li: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 10.5V17M8 7.5v.01M12 17v-6.5M12 13a2.5 2.5 0 0 1 5 0v4"/>',
  mega: '<path d="M3 10v4h3l6 4V6L6 10z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/>',
  book: '<path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H20v15H5.5A1.5 1.5 0 0 0 4 19.5z"/><path d="M4 19.5A1.5 1.5 0 0 0 5.5 21H20v-3"/><path d="M8 7h8"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  down: '<path d="m6 15 6-6 6 6"/>'
};
function ic(name, sm) {
  return '<svg class="ic' + (sm ? ' sm' : '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
}
document.querySelectorAll('i[data-ic]').forEach(function (el) {
  var t = document.createElement('span');
  t.innerHTML = ic(el.getAttribute('data-ic'), el.hasAttribute('data-sm'));
  el.replaceWith(t.firstChild);
});

var ov = null;           // /api/overview: tài khoản + số liệu + cấu hình AI
var threads = [];
var current = null;      // { acc, tid } của hội thoại đang mở
var currentData = null;  // { thread, contact, notes, settings, autoReply }
var view = 'chat';       // 'chat' | 'overview'
var qrFor = null;        // id tài khoản đang hiện QR
var lastQrKey = '';
var lastRenderKey = '';
var pendingOut = [];     // tin chữ đã bấm gửi, chờ Zalo xác nhận
var scrollNext = false;  // vừa mở hội thoại → cuộn xuống tin mới nhất
var lastAvatarKey = '';

function $(id) { return document.getElementById(id); }
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
  });
}
async function api(path, method, body) {
  var opts = { method: method || 'GET', headers: { 'Content-Type': 'application/json' } };
  if (body !== undefined) opts.body = JSON.stringify(body);
  var res = await fetch(path, opts);
  var data = await res.json().catch(function () { return {}; });
  data._status = res.status;
  return data;
}
function threadPath(acc, tid) { return '/api/threads/' + acc + '/' + encodeURIComponent(tid); }
function curPath(suffix) { return threadPath(current.acc, current.tid) + (suffix || ''); }
function isCurrent(t) { return current && current.acc === t.accountId && current.tid === t.threadId; }
function initial(name) { return esc((String(name || '?').trim()[0] || '?').toUpperCase()); }
function avatar(url, name, cls) {
  if (url) return '<img class="av ' + (cls || '') + '" src="' + esc(url) + '" alt="" referrerpolicy="no-referrer" loading="lazy">';
  return '<span class="av ' + (cls || '') + '">' + initial(name) + '</span>';
}
function setAvatar(el, url, name) {
  var tmp = document.createElement('div');
  tmp.innerHTML = avatar(url, name, el.classList.contains('lg') ? 'lg' : '');
  var next = tmp.firstChild; next.id = el.id; el.replaceWith(next);
}
var LABELS = ['[Ảnh]', '[Video]', '[Sticker]', '[GIF]', '[Tin nhắn thoại]', '[Vị trí]', '[Link]'];
function attachmentHtml(m) {
  var a = m.attachment;
  if (!a) return '';
  if (a.kind === 'photo' || a.kind === 'gif' || a.kind === 'sticker') {
    var src = a.thumb || a.url;
    return '<a href="' + esc(a.url || src) + '" target="_blank" rel="noopener"><img class="att-img" src="' + esc(src) + '" alt="" referrerpolicy="no-referrer" loading="lazy"></a>';
  }
  var icon = { file: 'file', video: 'video', link: 'link', voice: 'mic', location: 'pin' }[a.kind] || 'file';
  var label = a.name || ({ video: 'Xem video', voice: 'Nghe tin thoại', location: 'Mở vị trí' }[a.kind]) || a.url;
  return a.url ? '<a class="att-card" href="' + esc(a.url) + '" target="_blank" rel="noopener">' + ic(icon, true) + '<span>' + esc(label) + '</span></a>' : '';
}
function bodyText(m) {
  // Có tệp đính kèm hiển thị được thì bỏ nhãn kiểu "[Ảnh]" / "[File] tên" cho đỡ lặp.
  if (!m.attachment) return esc(m.text);
  var t = m.text || '';
  LABELS.forEach(function (l) { if (t.indexOf(l) === 0) t = t.slice(l.length).trim(); });
  if (m.attachment.kind === 'file' || m.attachment.kind === 'link') t = '';
  return esc(t);
}
function hhmm(d) { return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }); }
function timeOf(iso) {
  var d = new Date(iso);
  if (d.toDateString() === new Date().toDateString()) return hhmm(d);
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
}
function accountById(id) {
  var list = (ov && ov.accounts) || [];
  for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
  return null;
}
function dotClass(a) {
  var k = a.state.kind;
  return 'dot' + (k === 'connected' && a.listener === 'connected' ? ' on' : (k === 'kicked' || k === 'error') ? ' bad' : '');
}

// ── Tổng quan: mọi tài khoản sale ──
var bootId = '';
async function refreshOverview() {
  var r;
  try { r = await api('/api/overview'); } catch (e) { return; }
  if (!r.ok) return;
  // Cổng vừa cập nhật/khởi động lại: tải lại trang để có giao diện mới, trừ khi anh đang gõ dở.
  if (bootId && r.boot && r.boot !== bootId) {
    var a = document.activeElement;
    var typing = (a && /^(TEXTAREA|INPUT)$/.test(a.tagName) && a.value.trim()) ||
      Array.prototype.some.call(document.querySelectorAll('textarea'), function (el) { return el.value.trim() && el.defaultValue.trim() !== el.value.trim(); });
    if (!typing) { location.reload(); return; }
  }
  bootId = bootId || r.boot;
  ov = r;
  var accs = ov.accounts || [];
  var conn = accs.filter(function (a) { return a.state.kind === 'connected'; }).length;
  var bad = accs.filter(function (a) { return a.state.kind !== 'connected'; }).length;
  // "connected" mà listener rớt = gửi được nhưng KHÔNG nhận tin mới — phải nói rõ.
  var deaf = accs.filter(function (a) { return a.state.kind === 'connected' && a.listener !== 'connected'; }).length;
  var live = conn - deaf;
  var tone = !accs.length || bad ? 'bad' : deaf ? 'warn' : 'on';
  $('acc-sum').innerHTML = '<span class="conn-dot ' + tone + '"></span>' +
    (tone === 'on' ? 'Zalo ' + live + '/' + accs.length
      : tone === 'warn' ? 'Zalo rớt tin'
      : !accs.length ? 'Zalo chưa có'
      : 'Zalo lỗi ' + bad);
  $('b-overview').title = (tone === 'on' ? 'Zalo đang kết nối · ' : tone === 'warn' ? 'Zalo rớt nhận tin, đang nối lại · ' : '') + accs.map(function (a) {
    return a.label + ': ' + (a.state.kind === 'connected' ? (a.listener === 'connected' ? 'đang nhận tin' : 'gửi được, chưa nhận tin mới') : a.state.kind);
  }).join(' · ');

  renderAiInfo();

  renderAccountFilter(accs);
  renderOverview(accs, conn);
}
function renderAccountFilter(accs) {
  var sel = $('f-acc');
  var key = accs.map(function (a) { return a.id + ':' + a.label; }).join('|');
  if (sel.getAttribute('data-key') === key) return;
  sel.setAttribute('data-key', key);
  var cur = sel.value;
  sel.innerHTML = '<option value="">Tất cả tài khoản (' + accs.length + ')</option>' + accs.map(function (a) {
    return '<option value="' + a.id + '">' + esc(a.label) + '</option>';
  }).join('') + '<option value="wa">WhatsApp</option>';
  sel.value = cur;
}
function renderOverview(accs, conn) {
  var sum = { inbound: 0, newThreads: 0, waiting: 0 };
  accs.forEach(function (a) {
    var t = a.today || {};
    sum.inbound += t.inbound || 0; sum.newThreads += t.newThreads || 0; sum.waiting += t.waiting || 0;
  });
  $('k-conn').textContent = conn + '/' + accs.length;
  $('k-in').textContent = sum.inbound;
  $('k-new').textContent = sum.newThreads;
  $('k-wait').textContent = sum.waiting;
  $('k-wait-l').textContent = 'khách chờ quá ' + ov.waitMinutes + ' phút';

  if (!accs.length) {
    $('accts').innerHTML = '<tr><td colspan="8" class="muted">Chưa có tài khoản nào. Thêm sale ở bên dưới rồi bấm Quét QR.</td></tr>';
  } else {
    $('accts').innerHTML = accs.map(function (a) {
      var st = a.state, k = st.kind, t = a.today || {};
      var why = st.reason || st.message || '';
      var acts = '';
      if (k === 'logged_out' || k === 'error') acts += '<button class="solid" data-act="login" data-id="' + a.id + '">Quét QR</button>';
      if (k === 'awaiting_qr' || k === 'scanned') acts += '<button class="line" data-act="showqr" data-id="' + a.id + '">Xem QR</button>';
      if (k === 'kicked') acts += '<button class="solid" data-act="reconnect" data-id="' + a.id + '">Kết nối lại</button>';
      else if (k === 'connected' || k === 'error') acts += '<button class="' + (a.listener !== 'connected' ? 'solid' : 'line') + '" data-act="reconnect" data-id="' + a.id + '" title="Nối lại đường nhận tin, không cần quét QR">Kết nối lại</button>';
      if (k === 'connected') acts += '<button data-act="inbox" data-id="' + a.id + '">Hội thoại</button>';
      acts += '<button data-act="edit" data-id="' + a.id + '">Sửa</button>';
      if (k === 'connected' || k === 'kicked') acts += '<button data-act="logout" data-id="' + a.id + '">Đăng xuất</button>';
      acts += '<button data-act="archive" data-id="' + a.id + '">Lưu trữ</button>';
      var wait = t.waiting ? '<a href="#" class="waitlink" data-act="waiting" data-id="' + a.id + '">' + t.waiting + '</a>' : '0';
      return '<tr>' +
        '<td><div class="nm">' + esc(a.label) + '</div><div class="muted">' + esc(a.phone || '') + '</div></td>' +
        '<td><div class="st"><span class="' + dotClass(a) + '"></span>' + esc(LABEL[k] || k) + '</div>' +
          (why && k !== 'connected' ? '<div class="why">' + esc(why) + '</div>' : '') + '</td>' +
        '<td>' + esc(k === 'connected' ? (st.displayName || st.ownId) : '') + '</td>' +
        '<td class="num">' + (t.inbound || 0) + '</td><td class="num">' + (t.outbound || 0) + '</td>' +
        '<td class="num">' + (t.newThreads || 0) + '</td><td class="num">' + wait + '</td>' +
        '<td><div class="acts">' + acts + '</div></td></tr>';
    }).join('');
  }
  renderQr();
}
function renderQr() {
  var a = qrFor ? accountById(qrFor) : null;
  var panel = $('qr-panel');
  if (!a) { panel.hidden = true; lastQrKey = ''; return; }
  var st = a.state;
  panel.hidden = false;
  $('qr-title').textContent = 'Đăng nhập Zalo cho ' + a.label;
  $('qr-state').textContent = st.kind === 'connected'
    ? 'Đã kết nối: ' + (st.displayName || st.ownId) + '. Có thể đóng khung này.'
    : (LABEL[st.kind] || st.kind) + (st.reason || st.message ? ': ' + (st.reason || st.message) : '') + (st.kind === 'scanned' && st.displayName ? ': ' + st.displayName : '');
  // Chỉ tải lại ảnh khi Zalo phát mã mới — tải lại mỗi 3 giây làm ảnh nháy.
  var key = st.kind === 'awaiting_qr' ? a.id + '|' + st.since + '|' + st.attempt : '';
  $('qr').hidden = !key;
  if (key && key !== lastQrKey) $('qr').src = '/api/accounts/' + a.id + '/qr.png?k=' + encodeURIComponent(key);
  lastQrKey = key;
}
$('accts').onclick = async function (e) {
  var el = e.target.closest('[data-act]');
  if (!el) return;
  e.preventDefault();
  var id = Number(el.getAttribute('data-id'));
  var act = el.getAttribute('data-act');
  var a = accountById(id);
  if (!a) return;
  if (act === 'login') { qrFor = id; await api('/api/accounts/' + id + '/login', 'POST'); }
  else if (act === 'showqr') { qrFor = id; }
  else if (act === 'reconnect') {
    el.disabled = true;
    el.textContent = 'Đang nối lại…';
    var rr = await api('/api/accounts/' + id + '/reconnect', 'POST');
    if (!rr.ok) alert(rr.error || rr._status);
  }
  else if (act === 'inbox' || act === 'waiting') {
    $('f-acc').value = String(id);
    setWaiting(act === 'waiting');
    showChat();
    refreshThreads();
    return;
  } else if (act === 'edit') {
    var label = prompt('Tên sale', a.label);
    if (label === null) return;
    var phone = prompt('SĐT công ty', a.phone || '');
    if (phone === null) return;
    await api('/api/accounts/' + id, 'PATCH', { label: label, phone: phone });
  } else if (act === 'logout') {
    if (!confirm('Đăng xuất ' + a.label + ' và xoá phiên đã lưu? Sale sẽ phải quét QR lại.')) return;
    await api('/api/accounts/' + id + '/logout', 'POST');
  } else if (act === 'archive') {
    if (!confirm('Lưu trữ ' + a.label + '? Tài khoản bị đăng xuất và ẩn khỏi inbox. Tin nhắn cũ vẫn được giữ trong database.')) return;
    await api('/api/accounts/' + id + '/archive', 'POST');
  }
  refreshOverview();
};
$('b-qr-close').onclick = function () { qrFor = null; renderQr(); };
$('addform').onsubmit = async function (e) {
  e.preventDefault();
  var label = $('new-label').value.trim();
  if (!label) return;
  var r = await api('/api/accounts', 'POST', { label: label, phone: $('new-phone').value.trim() });
  if (!r.ok) { alert('Không thêm được: ' + (r.error || r._status)); return; }
  $('new-label').value = ''; $('new-phone').value = '';
  // Thêm xong là muốn quét ngay — sale thường đang đứng cạnh.
  qrFor = r.account.id;
  await api('/api/accounts/' + qrFor + '/login', 'POST');
  refreshOverview();
};

// ── Bộ đếm token / chi phí AI ──
var PURPOSE = { notes: 'Ghi chú khách', suggest: 'Gợi ý trả lời (bấm tay)', auto_reply: 'AI tự trả lời', project: 'Đọc nhóm dự án', report: 'Báo cáo hằng ngày', ghi_nhanh: 'Ghi nhanh danh bạ', quan_he: 'Quan hệ cá nhân', phap_nhan: 'Nhặt pháp nhân' };
var usage = null;
function vnd(n) { return Math.round(n || 0).toLocaleString('vi-VN') + 'đ'; }
function tok(n) {
  n = n || 0;
  if (n >= 1e6) return (n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' tr';
  if (n >= 1e3) return (n / 1e3).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + 'k';
  return String(n);
}
async function refreshUsage() {
  var r;
  try { r = await api('/api/ai-usage'); } catch (e) { return; }
  if (!r.ok) return;
  usage = r;
  renderAiInfo();
  if (view === 'overview') renderUsage();
}
function renderAiInfo() {
  var ai = (ov && ov.ai) || {};
  var base = ai.enabled
    ? 'AI ghi chú ' + (ai.notes ? 'bật' : 'tắt') + ', tự trả lời ' + ({ off: 'tắt', selected: 'theo hội thoại', all: 'tất cả' }[ai.autoReply] || ai.autoReply)
    : 'AI tắt';
  if (usage) {
    var b = usage.dailyBudgetVnd;
    base += ' · hôm nay ' + vnd(usage.today.vnd) + (b ? ' / ' + vnd(b) + (usage.today.vnd >= b ? ' (đã chạm trần)' : '') : '');
  }
  $('aiinfo').textContent = base;
}
function renderUsage() {
  var u = usage;
  $('u-rate').textContent = '· 1 USD = ' + u.usdVnd.toLocaleString('vi-VN') + 'đ' + (ov && ov.ai && ov.ai.projectModel ? ' · đọc nhóm bằng ' + ov.ai.projectModel : '');
  $('u-today').textContent = vnd(u.today.vnd); $('u-today-l').textContent = 'hôm nay · ' + u.today.calls + ' lần gọi';
  $('u-week').textContent = vnd(u.week.vnd); $('u-week-l').textContent = '7 ngày · ' + u.week.calls + ' lần gọi';
  $('u-month').textContent = vnd(u.month.vnd); $('u-month-l').textContent = 'tháng này · ' + u.month.calls + ' lần gọi';
  var b = u.dailyBudgetVnd;
  $('u-budget').textContent = b ? Math.min(100, Math.round(u.today.vnd * 100 / b)) + '%' : 'không';
  $('u-budget-l').textContent = b ? 'đã dùng của trần ' + vnd(b) + '/ngày' : 'trần mỗi ngày (AI_DAILY_BUDGET_VND)';
  function row(label, x, strong) {
    return '<tr><td' + (strong ? ' class="nm"' : '') + '>' + label + '</td><td class="num">' + x.calls + '</td><td class="num">' + tok(x.input) +
      '</td><td class="num">' + tok(x.output) + '</td><td class="num">' + tok(x.cacheRead) + '</td><td class="num">' + vnd(x.vnd) + '</td></tr>';
  }
  function head(t) { return '<tr><td colspan="6" class="muted" style="font-size:12px;font-weight:600;padding-top:14px">' + t + '</td></tr>'; }
  var html = '';
  if (!u.month.calls) html = '<tr><td colspan="6" class="muted">Tháng này chưa gọi AI lần nào.</td></tr>';
  else {
    html += head('Việc') + u.byPurpose.map(function (x) { return row(esc(PURPOSE[x.purpose] || x.purpose), x); }).join('');
    html += head('Model') + u.byModel.map(function (x) { return row(esc(x.model), x); }).join('');
    if (u.byGroup.length) html += head('Nhóm dự án tốn nhất') + u.byGroup.map(function (x) { return row(esc(x.name || x.groupId), x); }).join('');
    html += row('Tổng', u.month, true);
  }
  $('u-rows').innerHTML = html;
}

function showOverview() {
  view = 'overview';
  $('hunt-view').hidden = true; $('b-hunt').classList.remove('active'); hideMemory();
  $('mail-view').hidden = true; $('b-mail').classList.remove('active'); $('b-cal').classList.remove('active');
  $('overview').hidden = false;
  $('projects-view').hidden = true; $('b-projects').classList.remove('active');
  $('chat-head').hidden = true; $('msgs').hidden = true; $('composer').hidden = true; $('readonly').hidden = true;
  $('b-overview').classList.add('active');
  $('app').classList.add('in-chat', 'ov-mode');
  history.replaceState(null, '', '#sales');
  refreshOverview();
  refreshUsage();
}
function showChat() {
  view = 'chat';
  $('hunt-view').hidden = true; $('b-hunt').classList.remove('active'); hideMemory();
  $('mail-view').hidden = true; $('b-mail').classList.remove('active'); $('b-cal').classList.remove('active');
  $('overview').hidden = true;
  $('projects-view').hidden = true; $('b-projects').classList.remove('active');
  $('msgs').hidden = false;
  $('b-overview').classList.remove('active');
  if (current && currentData) {
    $('app').classList.remove('ov-mode');
    $('msgs').classList.remove('dash-mode');
    renderChat();
    history.replaceState(null, '', '#t=' + current.acc + '/' + encodeURIComponent(current.tid));
  } else {
    $('app').classList.remove('in-chat');
    $('app').classList.add('ov-mode');
    $('msgs').classList.add('dash-mode');
    history.replaceState(null, '', location.pathname);
  }
}
$('b-overview').onclick = function () { if (view === 'overview') showChat(); else showOverview(); };

// ── Danh sách hội thoại (lọc phía server: theo sale, đang chờ, tìm cả nội dung tin) ──
var waitingOnly = false, newOnly = false, lastPartyKey = '';
var PARTY = [['agency', 'Agency'], ['brand', 'Brand'], ['ncc', 'Nhà cung cấp'], ['khac', 'Khác']];
var PARTY_NAME = { agency: 'Agency', brand: 'Brand', ncc: 'NCC', khac: 'Khác' };
async function saveParty(party) {
  if (!current) return;
  var r = await api('/api/threads/' + current.acc + '/' + encodeURIComponent(current.tid) + '/party', 'POST', { party: party, org: $('party-org').value.trim() });
  if (!r.ok) { alert('Không lưu được: ' + (r.error || r._status)); return; }
  lastPartyKey = '';
  refreshThreads();
  if (typeof refreshCurrent === 'function') refreshCurrent();
}
function setWaiting(on) {
  waitingOnly = on;
  $('f-wait').classList.toggle('on', on);
}
// WhatsApp nằm chung danh sách với Zalo, xếp theo giờ. Các bộ lọc chỉ có ở Zalo
// (Mới kết bạn, Phân loại) thì ẩn WhatsApp; "Đang chờ" = tin cuối là của họ.
var waList = [];
function waInList() { return !newOnly && (!$('f-acc').value || $('f-acc').value === 'wa'); }
async function refreshWaList() {
  if (!waInList()) { waList = []; return; }
  var r;
  try { r = await api('/api/whatsapp?q=' + encodeURIComponent($('search').value.trim())); } catch (e) { return; }
  if (!r.ok) return;
  wa = wa || r;
  var fp = $('f-party').value;
  waList = r.chats.filter(function (c) {
    if (fp && (c.isGroup || (fp === 'none' ? c.party : c.party !== fp))) return false;
    return !waitingOnly || (!c.lastFromSelf && !c.isGroup);
  });
}
async function refreshThreads() {
  await refreshWaList();
  if ($('f-acc').value === 'wa') { threads = []; renderThreads(); return; }
  var params = [];
  if ($('f-acc').value) params.push('account=' + encodeURIComponent($('f-acc').value));
  if (waitingOnly) params.push('waiting=1');
  if (newOnly) params.push('new=1');
  if ($('f-party').value) params.push('party=' + encodeURIComponent($('f-party').value));
  var q = $('search').value.trim();
  if (q) params.push('q=' + encodeURIComponent(q));
  var r;
  try { r = await api('/api/threads' + (params.length ? '?' + params.join('&') : '')); } catch (e) { return; }
  if (!r.ok) return;
  threads = r.threads || [];
  renderThreads();
}
function renderThreads() {
  var filtered = $('f-acc').value || waitingOnly || newOnly || $('f-party').value || $('search').value.trim();
  var oneSale = !!$('f-acc').value;
  $('list-title').textContent = newOnly ? 'Mới kết bạn (7 ngày)' : waitingOnly ? 'Khách đang chờ trả lời' : 'Hội thoại';
  var ul = $('threads');
  if (!threads.length && !waList.length) { ul.innerHTML = '<li class="empty">' + (filtered ? 'Không có hội thoại nào khớp.' : 'Chưa có hội thoại nào.') + '</li>'; return; }
  var rows = threads.map(function (t) { return { at: t.lastAt, t: t }; })
    .concat(waList.map(function (c) { return { at: c.lastAt, w: c }; }))
    .sort(function (a, b) { return Date.parse(b.at) - Date.parse(a.at); });
  ul.innerHTML = rows.map(function (row) {
    if (row.w) return waRow(row.w);
    var t = row.t;
    var s = t.settings || {};
    var tags = '';
    if (t.threadType === 'group') tags += '<span class="chip">nhóm</span>';
    if (t.party) tags += '<span class="chip party-' + esc(t.party) + '" title="' + esc(t.partyOrg || '') + '">' + esc(PARTY_NAME[t.party] || t.party) + (t.partyOrg ? ' · ' + esc(t.partyOrg.slice(0, 18)) : '') + '</span>';
    if (t.newFriendAt) tags += '<span class="chip new-friend" title="' + esc('Kết bạn ' + timeOf(t.newFriendAt) + (t.newFriendFrom ? ' · ' + t.newFriendFrom : '')) + '">mới kết bạn</span>';
    if (s.needsHuman) tags += '<span class="chip inv">cần người</span>';
    else if (s.autoReply) tags += '<span class="chip">AI</span>';
    var onZalo = !(view === 'wa' && waSolo) && isCurrent(t);
    var unread = !onZalo && t.unread > 0;
    var nm = t.name || (t.threadType === 'group' ? 'Nhóm' : 'Khách Zalo');
    var cls = (onZalo ? 'active' : '') + (unread ? ' unread' : '');
    return '<li data-acc="' + t.accountId + '" data-id="' + esc(t.threadId) + '" class="' + cls + '">' + avatar(t.avatar, nm) +
      '<div class="t-body"><div class="t-top"><span class="t-name">' + esc(nm) + '</span>' +
      (oneSale ? '' : '<span class="t-sale" title="Sale">' + esc(t.accountLabel) + '</span>') +
      '<span class="t-time">' + timeOf(t.lastAt) + '</span></div>' +
      '<div class="t-bot"><span class="t-last">' + (t.lastFromSelf ? 'Sale: ' : '') + esc(t.lastText) + '</span>' + tags +
      (unread ? '<span class="unread-dot" title="' + t.unread + ' tin chưa đọc"></span>' : '') + '</div></div></li>';
  }).join('');
}
function waRow(c) {
  var on = view === 'wa' && waSolo && waCur === c.jid;
  var unread = !on && c.unread > 0;
  return '<li data-wa="' + esc(c.jid) + '" class="' + (on ? 'active' : '') + (unread ? ' unread' : '') + '">' + avatar('', c.name) +
    '<div class="t-body"><div class="t-top"><span class="t-name">' + esc(c.name) + '</span>' +
    '<span class="t-sale wa-tag" title="WhatsApp">WhatsApp</span>' +
    '<span class="t-time">' + timeOf(c.lastAt) + '</span></div>' +
    '<div class="t-bot"><span class="t-last">' + (c.lastFromSelf ? 'Anh: ' : '') + esc(c.lastText) + '</span>' +
    (c.isGroup ? '<span class="chip">nhóm</span>' : '') +
    (c.party ? '<span class="chip party-' + esc(c.party) + '" title="' + esc(c.partyOrg || '') + '">' + esc(PARTY_NAME[c.party] || c.party) + (c.partyOrg ? ' · ' + esc(c.partyOrg.slice(0, 18)) : '') + '</span>' : '') +
    (unread ? '<span class="unread-dot" title="' + c.unread + ' tin chưa đọc"></span>' : '') + '</div></div></li>';
}
$('threads').onclick = function (e) {
  var wli = e.target.closest('li[data-wa]');
  if (wli) { openWaChat(wli.getAttribute('data-wa')); return; }
  var li = e.target.closest('li[data-id]');
  if (li) openThread(Number(li.getAttribute('data-acc')), li.getAttribute('data-id'));
};
var searchTimer = null;
$('search').oninput = function () { clearTimeout(searchTimer); searchTimer = setTimeout(refreshThreads, 300); };
$('f-acc').onchange = refreshThreads;
$('f-wait').onclick = function () { setWaiting(!waitingOnly); refreshThreads(); };
$('f-party').onchange = refreshThreads;
$('party-btns').onclick = function (e) { var b = e.target.closest('[data-party]'); if (b) saveParty(b.getAttribute('data-party')); };
$('b-party-org').onclick = function () { saveParty(current && currentData && currentData.thread ? currentData.thread.party || '' : ''); };
$('f-new').onclick = function () { newOnly = !newOnly; $('f-new').classList.toggle('on', newOnly); refreshThreads(); };

// ── Biểu tượng cảm xúc: chèn emoji vào tin, và thả cảm xúc lên tin ──
var EMOJIS = ['😀','😁','😂','🤣','😊','😍','🥰','😘','😉','😎','🤔','😅','😆','😮','😢','😭','😡','😴','🤗','🙄',
  '👍','👎','👌','✌️','🙏','👏','💪','🤝','👋','🙌','❤️','💔','🔥','🎉','🎂','🌹','⭐','✅','❌','⚠️',
  '📌','📞','📦','🚚','💰','📝','📅','⏰','🆗','💯'];
var QUICK_RX = [['/-heart', '❤️'], ['/-strong', '👍'], [':>', '😆'], [':o', '😮'], [':-((', '😢'], [':-h', '😡']];
$('emo-pop').innerHTML = EMOJIS.map(function (e) { return '<button type="button" data-emo="' + e + '">' + e + '</button>'; }).join('');
$('b-emoji').onclick = function (e) { e.stopPropagation(); $('emo-pop').hidden = !$('emo-pop').hidden; };
$('emo-pop').onclick = function (e) {
  var b = e.target.closest ? e.target.closest('[data-emo]') : null;
  if (!b) return;
  var ta = $('text'), s = ta.selectionStart || ta.value.length, en = ta.selectionEnd || s, emo = b.getAttribute('data-emo');
  ta.value = ta.value.slice(0, s) + emo + ta.value.slice(en);
  ta.focus();
  ta.selectionStart = ta.selectionEnd = s + emo.length;
  ta.dispatchEvent(new Event('input'));
};
var rxPop = null;
function rxClose() { if (rxPop) { rxPop.remove(); rxPop = null; } }
function rxOpen(btn, msgId) {
  rxClose();
  var msgs = (currentData && currentData.thread && currentData.thread.messages) || [];
  var mine = '';
  msgs.forEach(function (m) {
    if (m.msgId !== msgId || !m.reactions) return;
    m.reactions.forEach(function (r) { if (r.mine) mine = r.icon; });
  });
  rxPop = document.createElement('div');
  rxPop.className = 'rx-pop';
  rxPop.innerHTML = QUICK_RX.map(function (x) {
    return '<button type="button" data-icon="' + esc(x[0]) + '" title="' + (x[0] === mine ? 'Gỡ' : 'Thả') + '"' + (x[0] === mine ? ' style="background:var(--veil)"' : '') + '>' + x[1] + '</button>';
  }).join('');
  document.body.appendChild(rxPop);
  var r = btn.getBoundingClientRect();
  rxPop.style.top = Math.max(8, r.top - rxPop.offsetHeight - 6) + 'px';
  rxPop.style.left = Math.max(8, Math.min(window.innerWidth - rxPop.offsetWidth - 8, r.left - rxPop.offsetWidth / 2)) + 'px';
  rxPop.onclick = async function (e) {
    e.stopPropagation();
    var b = e.target.closest ? e.target.closest('[data-icon]') : null;
    if (!b) return;
    var icon = b.getAttribute('data-icon');
    var res = await api(curPath('/react'), 'POST', { msgId: msgId, icon: icon === mine ? '' : icon });
    if (!res.ok) {
      var er = rxPop && rxPop.querySelector('.err');
      if (rxPop && !er) { er = document.createElement('span'); er.className = 'err'; rxPop.appendChild(er); }
      if (er) er.textContent = res.reason || res.error || 'Không thả được';
      return;
    }
    rxClose();
    lastRenderKey = '';
    refreshCurrent(false);
  };
}
$('msgs').addEventListener('click', function (e) {
  var b = e.target.closest ? e.target.closest('[data-rx]') : null;
  if (b) { e.preventDefault(); e.stopPropagation(); rxOpen(b, b.getAttribute('data-rx')); }
});
document.addEventListener('click', function (e) {
  if (!$('emo-pop').hidden && !$('emo-pop').contains(e.target) && e.target !== $('b-emoji')) $('emo-pop').hidden = true;
  if (rxPop && !rxPop.contains(e.target)) rxClose();
});
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { $('emo-pop').hidden = true; rxClose(); } });
$('msgs').addEventListener('scroll', rxClose);

// ── Chuyển tiếp một tin sang hội thoại khác (cùng tài khoản, tối đa 5 nơi) ──
var fw = { msg: null, picked: [], list: [], timer: null, seq: 0 };
function fwOpen(msgId) {
  var msgs = (currentData && currentData.thread && currentData.thread.messages) || [];
  var m = null;
  for (var i = 0; i < msgs.length; i++) if (msgs[i].msgId === msgId) m = msgs[i];
  if (!m) return;
  fw.msg = m; fw.picked = [];
  $('fw-prev').textContent = (m.attachment && m.attachment.name ? m.attachment.name + ' ' : '') + (m.text || '');
  $('fw-q').value = '';
  $('fw-err').textContent = '';
  $('fw-send').disabled = true;
  $('fw-send').textContent = 'Gửi';
  $('fw-back').classList.add('open');
  fwSearch();
  $('fw-q').focus();
}
function fwClose() { $('fw-back').classList.remove('open'); }
async function fwSearch() {
  var seq = ++fw.seq;
  var q = $('fw-q').value.trim();
  var r = await api('/api/threads?account=' + current.acc + (q ? '&q=' + encodeURIComponent(q) : ''));
  if (seq !== fw.seq || !r.ok) return;
  fw.list = (r.threads || []).filter(function (t) { return t.threadId !== current.tid; }).slice(0, 40);
  fwRender();
}
function fwRender() {
  var html = fw.list.map(function (t, i) {
    var on = fw.picked.indexOf(t.threadId) >= 0;
    return '<li data-i="' + i + '" class="' + (on ? 'on' : '') + '"><span class="ck">' + (on ? '✓' : '') + '</span>' + avatar(t.avatar, t.name) +
      '<div class="who"><b>' + esc(t.name || 'Không tên') + '</b><span>' + (t.threadType === 'group' ? 'Nhóm' : 'Chat 1-1') + '</span></div></li>';
  }).join('');
  $('fw-list').innerHTML = html || '<li class="empty">Không thấy hội thoại nào.</li>';
  Array.prototype.forEach.call($('fw-list').querySelectorAll('li[data-i]'), function (li) {
    li.onclick = function () {
      var id = fw.list[Number(li.dataset.i)].threadId;
      var k = fw.picked.indexOf(id);
      if (k >= 0) fw.picked.splice(k, 1);
      else if (fw.picked.length < 5) fw.picked.push(id);
      else { $('fw-err').textContent = 'Tối đa 5 nơi một lần.'; return; }
      $('fw-err').textContent = '';
      $('fw-send').disabled = !fw.picked.length;
      $('fw-send').textContent = fw.picked.length ? 'Gửi tới ' + fw.picked.length + ' nơi' : 'Gửi';
      fwRender();
    };
  });
}
async function fwSend() {
  if (!fw.msg || !fw.picked.length) return;
  $('fw-send').disabled = true;
  $('fw-err').textContent = 'Đang gửi…';
  var r = await api(curPath('/forward'), 'POST', { msgId: fw.msg.msgId, targets: fw.picked });
  var res = r.results || [];
  var bad = res.filter(function (x) { return !x.ok; });
  if (r.ok && !bad.length) { fwClose(); refreshThreads(); return; }
  $('fw-err').textContent = bad.length
    ? 'Lỗi ' + bad.length + '/' + res.length + ' nơi: ' + bad.map(function (x) { return x.reason; }).join('; ')
    : (r.reason || r.error || 'Gửi không được.');
  fw.picked = bad.map(function (x) { return x.threadId; });
  $('fw-send').disabled = !fw.picked.length;
  fwRender();
}
$('msgs').addEventListener('click', function (e) {
  var b = e.target.closest ? e.target.closest('[data-fw]') : null;
  if (b) { e.preventDefault(); fwOpen(b.getAttribute('data-fw')); }
});
$('fw-close').onclick = fwClose;
$('fw-back').onclick = function (e) { if (e.target === $('fw-back')) fwClose(); };
$('fw-q').oninput = function () { clearTimeout(fw.timer); fw.timer = setTimeout(fwSearch, 250); };
$('fw-send').onclick = fwSend;
document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('fw-back').classList.contains('open')) fwClose(); });

// ── Tin nhắn mới: bạn bè chưa có hội thoại, hoặc một số điện thoại ──
var nm = { to: null, timer: null, seq: 0 };
function nmPhone(q) {
  var d = String(q || '').replace(/[ .()-]/g, '');
  return /^([+]?84|0)[0-9]{8,10}$/.test(d) ? d : '';
}
function nmOpen() {
  var accs = ((ov && ov.accounts) || []).filter(function (a) { return a.state.kind === 'connected'; });
  if (!accs.length) { alert('Chưa có tài khoản Zalo nào đang kết nối.'); return; }
  if (!(ov && ov.inboxSend)) { alert('Inbox đang ở chế độ chỉ xem (INBOX_SEND=false).'); return; }
  var prefer = Number($('f-acc').value) || (current && current.acc) || accs[0].id;
  $('nm-acc').innerHTML = accs.map(function (a) {
    return '<option value="' + a.id + '"' + (a.id === prefer ? ' selected' : '') + '>Gửi từ: ' + esc(a.label) + '</option>';
  }).join('');
  $('nm-acc').hidden = accs.length < 2;
  nmPick(null);
  $('nm-q').value = '';
  $('nm-text').value = '';
  $('nm-back').classList.add('open');
  nmSearch();
  $('nm-q').focus();
}
function nmClose() { $('nm-back').classList.remove('open'); }
function nmPick(p) {
  nm.to = p;
  $('nm-err').textContent = '';
  $('nm-pick').hidden = !!p;
  $('nm-to').hidden = !p;
  $('nm-text').hidden = !p;
  $('nm-send').hidden = !p;
  if (!p) return;
  $('nm-av').innerHTML = avatar(p.avatar, p.name);
  $('nm-name').textContent = p.name + (p.phone ? ' · ' + p.phone : '');
  $('nm-text').focus();
}
async function nmSearch() {
  var acc = Number($('nm-acc').value);
  var q = $('nm-q').value.trim();
  var seq = ++nm.seq;
  var r = await api('/api/accounts/' + acc + '/people?q=' + encodeURIComponent(q));
  if (seq !== nm.seq) return;
  var people = (r.ok && r.people) || [];
  var phone = nmPhone(q);
  var html = '';
  if (phone) html += '<li data-phone="' + esc(phone) + '">' + ic('search', true) + '<div class="who"><b>Tìm ' + esc(phone) + ' trên Zalo</b><span>Nhắn được cả người chưa kết bạn, nếu họ không chặn tin người lạ</span></div></li>';
  html += people.map(function (p, i) {
    return '<li data-i="' + i + '">' + avatar(p.avatar, p.name) + '<div class="who"><b>' + esc(p.name || p.zaloName || 'Không tên') + '</b><span>' +
      esc([p.isFriend ? 'Bạn bè' : 'Đã từng chat', p.phone].filter(Boolean).join(' · ')) + '</span></div></li>';
  }).join('');
  if (!html) html = '<li class="empty">' + (q ? 'Không thấy ai. Gõ số điện thoại để tìm trên Zalo.' : 'Danh bạ trống.') + '</li>';
  $('nm-people').innerHTML = html;
  Array.prototype.forEach.call($('nm-people').querySelectorAll('li[data-i]'), function (li) {
    li.onclick = function () { var p = people[Number(li.dataset.i)]; nmPick({ uid: p.uid, name: p.name || p.zaloName, avatar: p.avatar, phone: p.phone }); };
  });
  var pl = $('nm-people').querySelector('li[data-phone]');
  if (pl) pl.onclick = function () { nmLookup(pl.dataset.phone); };
}
async function nmLookup(phone) {
  $('nm-err').textContent = 'Đang tìm ' + phone + '…';
  var r = await api('/api/accounts/' + $('nm-acc').value + '/lookup', 'POST', { phone: phone });
  if (!r.ok) { $('nm-err').textContent = r.reason || r.error || 'Không tìm được.'; return; }
  nmPick({ uid: r.uid, name: r.name || phone, avatar: r.avatar, phone: phone });
}
async function nmSend() {
  var text = $('nm-text').value.trim();
  if (!nm.to || !text) return;
  var acc = Number($('nm-acc').value);
  $('nm-send').disabled = true;
  $('nm-err').textContent = '';
  try {
    var r = await api('/api/accounts/' + acc + '/message', 'POST', { uid: nm.to.uid, text: text });
    if (!r.ok) { $('nm-err').textContent = r.reason || r.error || 'Gửi không được.'; return; }
    nmClose();
    await refreshThreads();
    openThread(acc, r.threadId);
  } finally {
    $('nm-send').disabled = false;
  }
}
$('b-new').onclick = nmOpen;
$('nm-close').onclick = nmClose;
$('nm-back').onclick = function (e) { if (e.target === $('nm-back')) nmClose(); };
$('nm-change').onclick = function () { nmPick(null); $('nm-q').focus(); };
$('nm-acc').onchange = function () { nmPick(null); nmSearch(); };
$('nm-q').oninput = function () { clearTimeout(nm.timer); nm.timer = setTimeout(nmSearch, 250); };
$('nm-q').onkeydown = function (e) {
  if (e.key !== 'Enter') return;
  var first = $('nm-people').querySelector('li[data-phone], li[data-i]');
  if (first) first.click();
};
$('nm-send').onclick = nmSend;
$('nm-text').onkeydown = function (e) { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) nmSend(); };
document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('nm-back').classList.contains('open')) nmClose(); });

// ── Một hội thoại ──
async function openThread(acc, tid) {
  current = { acc: acc, tid: tid };
  currentData = null;
  $('remind-box').hidden = true;
  lastRenderKey = '';
  lastAvatarKey = '';
  scrollNext = true;
  $('suggestion').className = '';
  $('send-err').textContent = '';
  clearImg();
  $('app').classList.add('in-chat');
  $('app').classList.remove('ov-mode');
  $('msgs').classList.remove('dash-mode');
  await refreshCurrent(true);
  showChat();
  renderThreads();
  if (ov && ov.inboxSend) $('text').focus();
}
async function refreshCurrent(full) {
  if (!current || view !== 'chat' && !full) return;
  var r;
  try { r = await api(curPath()); } catch (e) { return; }
  if (!r.ok) return;
  currentData = r;
  if (view === 'chat') renderChat();
  renderSide(!!full);
}
// Mã biểu tượng cảm xúc của Zalo → emoji.
var REACT = {
  '/-heart': '❤️', '/-strong': '👍', ':>': '😆', ':o': '😮', ':-((': '😢', ':-h': '😡', ':-*': '😘', ":')": '😂',
  '/-shit': '💩', '/-rose': '🌹', '/-break': '💔', '/-weak': '👎', ';xx': '😍', ';-/': '😕', ';-)': '😉', '/-fade': '🌇',
  '/-li': '☀️', '/-bd': '🎂', '/-bome': '💣', '/-ok': '👌', '/-v': '✌️', '/-thanks': '🙏', '/-punch': '👊', '/-share': '🔗',
  '_()_': '🙏', '/-no': '🙅', '/-bad': '👎', '/-loveu': '🥰', '--b': '😞', ':((': '😭', 'x-)': '😎', '8-)': '🤓',
  ';-d': '😁', 'b-)': '😎', ':--|': '😐', 'p-(': '😟', ':-bye': '👋', '|-)': '😴', ':wipe': '😓', ':-dig': '🤔',
  '&-(': '😧', ':handclap': '👏', '>-|': '😠', ':-f': '🪑', ':-l': '🪑', ':-r': '🪑', ';-x': '🤐', ':-o': '😲',
  ';-s': '😳', ';-a': '😨', ':-<': '☹️', ':))': '😄', '$-)': '🤑', '/-beer': '🍺'
};
function reactSig(rs) { return rs.map(function (r) { return r.icon + r.n; }).join(','); }
function reactsHtml(m) {
  if (!m.reactions || !m.reactions.length) return '';
  return '<div class="reacts' + (m.isSelf ? ' me' : '') + '">' + m.reactions.map(function (r) {
    return '<span class="react" title="' + esc(r.names.join(', ')) + '">' + esc(REACT[r.icon] || r.icon) + (r.n > 1 ? ' ' + r.n : '') + '</span>';
  }).join('') + '</div>';
}
function renderChat() {
  var t = currentData.thread;
  var c = currentData.contact;
  var isGroup = t.threadType === 'group';
  var canSend = !!(ov && ov.inboxSend);
  $('chat-head').hidden = false;
  $('composer').hidden = !canSend;
  $('readonly').hidden = canSend;
  $('c-name').textContent = t.name || (isGroup ? 'Nhóm' : 'Khách Zalo');
  var what = isGroup ? 'Nhóm Zalo' : c && c.phone ? c.phone : c && c.isFriend ? 'Bạn bè Zalo' : 'Chat 1-1';
  $('c-sub').textContent = 'Sale: ' + t.accountLabel + ' · ' + what;
  // Chỉ thay ảnh khi đổi người/đổi ảnh — vẽ lại mỗi 3 giây sẽ làm ảnh nháy.
  var avKey = t.accountId + '|' + t.threadId + '|' + (t.avatar || '') + '|' + (t.name || '');
  if (avKey !== lastAvatarKey) {
    lastAvatarKey = avKey;
    setAvatar($('c-avatar'), t.avatar, t.name || (isGroup ? 'N' : 'K'));
    $('contact-card').hidden = !c;
    if (c) {
      setAvatar($('p-avatar'), c.avatar, c.name);
      $('p-name').textContent = c.name || '—';
      $('p-zname').textContent = c.zaloName && c.zaloName !== c.name ? 'Tên Zalo: ' + c.zaloName : '';
      var rows = [
        ['SĐT', c.phone || 'ẩn / chưa có'],
        ['Giới tính', c.gender === 'nam' ? 'Nam' : c.gender === 'nu' ? 'Nữ' : '—'],
        ['Ngày sinh', c.dob || '—'],
        ['Bạn bè', c.isFriend ? 'Đã kết bạn với sale' : 'Chưa kết bạn'],
      ];
      $('p-fields').innerHTML = rows.map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + esc(r[1]) + '</dd>'; }).join('');
    }
  }

  $('party-sect').hidden = isGroup;
  var pk = t.accountId + '|' + t.threadId + '|' + (t.party || '') + '|' + (t.partyOrg || '');
  if (pk !== lastPartyKey) {
    lastPartyKey = pk;
    $('party-btns').innerHTML = PARTY.map(function (x) {
      return '<button class="' + (t.party === x[0] ? 'solid' : 'line') + '" data-party="' + x[0] + '">' + x[1] + '</button>';
    }).join('');
    $('party-org').value = t.partyOrg || '';
  }

  var ai = (ov && ov.ai) || {};
  var s = currentData.settings || {};
  $('c-auto-wrap').hidden = !(ai.enabled && ai.autoReply === 'selected' && !isGroup);
  $('c-auto').checked = !!s.autoReply;
  $('c-human').hidden = !s.needsHuman;
  $('b-suggest').disabled = !ai.enabled;
  $('b-suggest').title = ai.enabled ? 'AI soạn nháp, bạn duyệt rồi mới gửi' : 'Đặt ANTHROPIC_API_KEY để dùng gợi ý AI';

  var msgs = t.messages || [];
  var key = t.accountId + '/' + t.threadId + ':' + msgs.length + ':' + (msgs.length ? msgs[msgs.length - 1].msgId + (msgs[msgs.length - 1].by || '') : '') +
    ':' + msgs.map(function (m) { return m.reactions ? m.msgId + reactSig(m.reactions) : ''; }).join('') +
    ':' + msgs.map(function (m) { return m.attachment && m.attachment.url ? 'u' : ''; }).join('') + ':p' + pendingOut.length;
  if (key === lastRenderKey) return;
  lastRenderKey = key;

  var box = $('msgs');
  var atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  if (!msgs.length && !pendingOut.length) { box.innerHTML = '<div class="welcome"><p>Chưa có tin nào.</p></div>'; return; }
  // Gom các tin liền nhau của cùng một người (cách nhau < 5 phút): sát nhau hơn,
  // và chỉ tin cuối cụm mới ghi giờ.
  function sameRun(a, b) {
    return a && b && a.isSelf === b.isSelf && a.fromId === b.fromId && Math.abs(new Date(b.at) - new Date(a.at)) < 5 * 60000;
  }
  var html = '';
  var lastDay = '';
  msgs.forEach(function (m, i) {
    var d = new Date(m.at);
    var day = d.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
    var newDay = day !== lastDay;
    if (newDay) { html += '<div class="day">' + esc(day) + '</div>'; lastDay = day; }
    var prev = msgs[i - 1], next = msgs[i + 1];
    var cont = !newDay && sameRun(prev, m);
    var nextDay = next && new Date(next.at).toDateString() !== d.toDateString();
    var last = !sameRun(m, next) || nextDay;
    var att = attachmentHtml(m), body = bodyText(m);
    var showFrom = isGroup && !m.isSelf && !cont;
    var media = att.indexOf('att-img') >= 0 && !body && !showFrom;
    html += '<div class="msg' + (m.isSelf ? ' me' : '') + (cont ? ' cont' : '') + (media ? ' media' : '') + '">' +
      (showFrom ? '<div class="from">' + esc(m.fromName || m.fromId) + '</div>' : '') + att + body +
      (canSend ? '<button class="icon fwb" data-fw="' + esc(m.msgId) + '" title="Chuyển tiếp">' + ic('fwd', true) + '</button>' : '') +
      (canSend && m.cliMsgId ? '<button class="icon rxb" data-rx="' + esc(m.msgId) + '" title="Thả cảm xúc">🙂</button>' : '') + '</div>' + reactsHtml(m);
    if (last) {
      var by = m.isSelf ? (m.by === 'ai' ? ' · AI gửi' : m.by === 'inbox' ? ' · quản lý gửi từ web' : m.by === 'auto' ? ' · cổng tự gửi' : ' · sale gửi từ điện thoại') : '';
      html += '<div class="stamp' + (m.isSelf ? ' me' : '') + '">' + hhmm(d) + by + '</div>';
    }
  });
  // Tin vừa bấm gửi, Zalo chưa xác nhận: hiện ngay, mờ, "đang gửi…".
  pendingOut.forEach(function (p) {
    if (current && p.key === current.acc + '|' + current.tid) html += '<div class="msg me pending">' + esc(p.text) + '</div><div class="stamp me">đang gửi…</div>';
  });
  box.innerHTML = '<div class="stream">' + html + '</div>';
  if (atBottom || scrollNext) box.scrollTop = box.scrollHeight;
  scrollNext = false;
}
function list(items) {
  if (!items || !items.length) return '<div class="muted">—</div>';
  return '<ul class="plain">' + items.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
}
function renderSide(includeManual) {
  var n = currentData.notes || {};
  var s = currentData.settings || {};
  var aiOn = !!(ov && ov.ai && ov.ai.enabled);
  $('side-empty').hidden = true;
  $('side-body').hidden = false;
  $('human-box').hidden = !s.needsHuman;
  $('human-reason').textContent = s.needsHumanReason || '';
  $('thread-id').textContent = 'Sale #' + currentData.thread.accountId + ' · Thread ID: ' + currentData.thread.threadId;
  $('b-refresh-notes').disabled = !aiOn;

  var a = n.ai;
  if (!a) {
    $('ai-notes').innerHTML = '<span class="muted">' + (!aiOn ? 'AI đang tắt. Đặt ANTHROPIC_API_KEY trong .env để AI ghi chú khách.' : ov.ai.notes ? 'Chưa có. AI sẽ tự ghi sau tin tiếp theo của khách, hoặc bấm Cập nhật.' : 'Chưa có. Bấm Cập nhật để AI đọc hội thoại.') + '</span>';
  } else {
    var rows = [['Tên', a.name], ['SĐT', a.phone], ['Email', a.email], ['Công ty', a.company], ['Địa chỉ', a.address], ['Thái độ', SENTIMENT[a.sentiment] || a.sentiment]]
      .filter(function (r) { return r[1]; })
      .map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + esc(r[1]) + '</dd>'; }).join('');
    $('ai-notes').innerHTML =
      '<div style="color:var(--ink)">' + esc(a.summary) + '</div>' +
      (rows ? '<dl style="margin-top:10px">' + rows + '</dl>' : '') +
      '<div class="k">Nhu cầu</div>' + list(a.needs) +
      '<div class="k">Việc cần làm</div>' + list(a.followUps) +
      (a.tags && a.tags.length ? '<div class="tags">' + a.tags.map(function (x) { return '<span class="chip">' + esc(x) + '</span>'; }).join('') + '</div>' : '') +
      '<div class="muted" style="margin-top:10px">Cập nhật ' + (n.aiUpdatedAt ? new Date(n.aiUpdatedAt).toLocaleString('vi-VN') : '') + '</div>';
  }
  if (includeManual) { $('manual').value = n.manual || ''; $('manual-status').textContent = ''; }
  if (includeManual) loadLegal();
  renderProject(includeManual);
}

// ── Pháp nhân (MST, địa chỉ xuất hoá đơn) AI nhặt từ hội thoại ──
var legalData = [];
var LEGAL_FIELDS = [['name', 'Tên pháp lý'], ['taxCode', 'MST'], ['address', 'Địa chỉ'], ['phone', 'SĐT'], ['email', 'Email HĐ'], ['representative', 'Đại diện'], ['bankAccount', 'Tài khoản']];
async function loadLegal() {
  var at = current;
  $('legal-body').innerHTML = '<span class="muted">Đang tải…</span>';
  var r;
  try { r = await api('/api/legal?thread=' + encodeURIComponent(current.tid)); } catch (e) { return; }
  if (at !== current) return;
  legalData = r.ok ? r.entities : [];
  renderLegal();
}
function legalText(e) {
  return LEGAL_FIELDS.filter(function (f) { return e[f[0]]; }).map(function (f) { return f[0] === 'name' ? e.name : f[1] + ': ' + e[f[0]]; }).join(String.fromCharCode(10));
}
function renderLegal() {
  if (!legalData.length) {
    $('legal-body').innerHTML = '<span class="muted">Chưa thấy. Khi có ai gửi tên công ty + MST / địa chỉ xuất hoá đơn, AI tự lưu ở đây và vào Bộ nhớ chung.</span>';
    return;
  }
  $('legal-body').innerHTML = legalData.map(function (e) {
    var rows = LEGAL_FIELDS.slice(1).filter(function (f) { return e[f[0]]; })
      .map(function (f) { return '<dt>' + f[1] + '</dt><dd>' + esc(e[f[0]]) + '</dd>'; }).join('');
    var other = (e.seen || []).filter(function (v) { return v.threadId !== current.tid; }).map(function (v) { return v.threadName || 'hội thoại khác'; });
    return '<div class="legal" data-id="' + e.id + '" style="margin-bottom:12px">' +
      '<div style="color:var(--ink);font-weight:600">' + esc(e.name) + (SIDE[e.side] ? ' <span class="chip' + (e.side === 'khach' ? ' inv' : '') + '">' + SIDE[e.side] + '</span>' : '') + '</div>' +
      (rows ? '<dl style="margin-top:6px">' + rows + '</dl>' : '') +
      (other.length ? '<div class="muted" style="margin-top:4px">Cũng thấy ở: ' + esc(other.join(', ')) + '</div>' : '') +
      '<div class="row" style="gap:6px;margin-top:6px"><button class="line" data-legal="copy">Chép</button><button data-legal="edit">Sửa</button><button data-legal="del" style="color:var(--hollow)">Xoá</button></div>' +
      '</div>';
  }).join('');
}
$('legal-body').onclick = async function (ev) {
  var act = ev.target.getAttribute('data-legal');
  var box = ev.target.closest('[data-id]');
  if (!act || !box) return;
  var id = Number(box.getAttribute('data-id'));
  var e = legalData.filter(function (x) { return x.id === id; })[0];
  if (!e) return;
  if (act === 'copy') {
    try { await navigator.clipboard.writeText(legalText(e)); ev.target.textContent = 'Đã chép'; } catch (err) { prompt('Chép thông tin:', legalText(e)); }
    return;
  }
  if (act === 'del') {
    if (!confirm('Xoá pháp nhân ' + e.name + '?')) return;
    await api('/api/legal/' + id, 'DELETE');
    loadLegal();
    return;
  }
  var patch = {};
  for (var i = 0; i < LEGAL_FIELDS.length; i++) {
    var v = prompt(LEGAL_FIELDS[i][1], e[LEGAL_FIELDS[i][0]] || '');
    if (v === null) return;
    patch[LEGAL_FIELDS[i][0]] = v;
  }
  var r = await api('/api/legal/' + id, 'POST', patch);
  if (!r.ok) { alert('Không lưu được: ' + (r.error || r._status)); return; }
  loadLegal();
};
$('b-legal-scan').onclick = async function () {
  $('b-legal-scan').disabled = true;
  var r = await api('/api/legal/scan', 'POST');
  $('b-legal-scan').disabled = false;
  if (!r.ok) { alert(r.error || 'Không quét được'); return; }
  loadLegal();
};

// ── Quan hệ cá nhân (người gắn sao) ──
var relData = null;
async function loadRel() {
  relData = null;
  $('rel-body').innerHTML = '<span class="muted">Đang tải…</span>';
  var at = current;
  var r;
  try { r = await api(curPath('/relationship')); } catch (e) { return; }
  if (at !== current) return;
  relData = r.ok ? r.relationship : null;
  renderRel();
}
function renderRel() {
  var r = relData;
  var star = $('b-rel-star');
  $('b-rel-refresh').hidden = !(r && r.important);
  if (!r) { $('rel-body').innerHTML = '<span class="muted">Không tải được.</span>'; star.hidden = true; return; }
  star.hidden = false;
  star.textContent = r.important ? '★ Bỏ sao' : '☆ Gắn sao';
  if (!r.important) {
    $('rel-body').innerHTML = r.suggest
      ? '<div style="color:var(--ink)">AI gợi ý: anh nhắn qua lại khá nhiều với người này (' + r.suggest.mine + ' tin của anh, ' + r.suggest.theirs + ' tin của họ trong 60 ngày). Gắn sao để AI ghi lại họ là người thế nào.</div>' +
        '<div class="acts"><button class="line" data-rel="star">★ Gắn sao</button><button class="line" data-rel="dismiss">Bỏ qua</button></div>'
      : '<span class="muted">Gắn sao cho người quan trọng. AI sẽ ghi lại gia đình, sở thích, chuyện họ kể, dịp nên hỏi thăm và điều anh đã hứa.</span>';
    return;
  }
  var p = r.personal;
  if (!p) { $('rel-body').innerHTML = '<span class="muted">AI sẽ đọc hội thoại trong ít phút, hoặc bấm Cập nhật.</span>'; return; }
  var dates = (p.dates || []).map(function (d) { return d.what + (d.when ? ' (' + d.when.split('-').reverse().join('/') + ')' : ''); });
  $('rel-body').innerHTML =
    (p.nextTouch ? '<div class="touch">' + esc(p.nextTouch) + '</div>' : '') +
    '<div class="k">Về họ</div>' + list(p.facts) +
    (dates.length ? '<div class="k">Dịp hỏi thăm</div>' + list(dates) : '') +
    (p.promises && p.promises.length ? '<div class="k">Anh đã hứa</div>' + list(p.promises) : '') +
    (p.tone ? '<div class="k">Xưng hô</div><div style="color:var(--ink)">' + esc(p.tone) + '</div>' : '') +
    '<div class="muted" style="margin-top:10px">Cập nhật ' + (r.personalAt ? new Date(r.personalAt).toLocaleString('vi-VN') : '') + ' · đã chép vào Bộ nhớ chung</div>';
}
async function relRefresh() {
  $('rel-body').innerHTML = '<span class="muted">AI đang đọc hội thoại…</span>';
  var at = current;
  var r = await api(curPath('/relationship-refresh'), 'POST');
  if (at !== current) return;
  if (r.ok) { relData = r.relationship; renderRel(); }
  else $('rel-body').textContent = 'AI lỗi: ' + (r.error || r._status);
}
async function relSet(patch) {
  var at = current;
  var r = await api(curPath('/relationship'), 'POST', patch);
  if (at !== current || !r.ok) return;
  relData = r.relationship;
  renderRel();
  if (patch.important && !relData.personal && ov && ov.ai && ov.ai.enabled) relRefresh();
}
$('b-rel-star').onclick = function () { if (relData) relSet({ important: !relData.important }); };
$('b-rel-refresh').onclick = relRefresh;
$('rel-body').onclick = function (e) {
  var b = e.target.closest('[data-rel]');
  if (!b) return;
  if (b.dataset.rel === 'star') relSet({ important: true });
  else relSet({ dismissed: true });
};

// ── Gửi / gợi ý ──
function growText() {
  var t = $('text');
  t.style.height = 'auto';
  t.style.height = Math.min(t.scrollHeight, 200) + 'px';
}
$('text').oninput = growText;

// ── Ảnh / file: dán (Cmd+V), chọn hoặc kéo thả → xem trước → gửi kèm chú thích ──
var pendingImg = null, pendingFile = null;
var FILE_MAX = 25 * 1024 * 1024;
var IMG_MAX_SIDE = 2560;
function clearImg() {
  pendingImg = null; pendingFile = null;
  $('img-preview').hidden = true;
  $('img-thumb').hidden = false; $('file-ic').hidden = true;
  $('img-thumb').removeAttribute('src');
  $('img-file').value = '';
}
// Ảnh png/jpg/gif/webp gửi dạng ảnh; mọi thứ khác (pdf, doc, xls, zip, cả ảnh heic…) gửi dạng file.
function takeAny(file) {
  if (!file) return;
  if (/^image[/](png|jpeg|gif|webp)$/.test(file.type)) takeImage(file); else takeFile(file);
}
function takeFile(file) {
  if (!/[.][a-z0-9]{1,8}$/i.test(file.name)) { $('send-err').textContent = 'File cần có đuôi (ví dụ .pdf, .docx).'; return; }
  if (file.size > FILE_MAX) { $('send-err').textContent = 'File quá lớn (tối đa 25MB).'; return; }
  if (!file.size) { $('send-err').textContent = 'File rỗng.'; return; }
  var reader = new FileReader();
  reader.onload = function () {
    pendingImg = null;
    pendingFile = { name: file.name, data: reader.result };
    $('img-thumb').hidden = true; $('img-thumb').removeAttribute('src');
    $('file-ic').innerHTML = ic('file'); $('file-ic').hidden = false;
    var kb = file.size / 1024;
    $('img-info').textContent = file.name + ' · ' + (kb > 1024 ? (kb / 1024).toFixed(1) + ' MB' : Math.max(1, Math.round(kb)) + ' KB') + '. Gõ lời nhắn nếu muốn, rồi bấm Gửi.';
    $('img-preview').hidden = false;
    $('send-err').textContent = '';
    $('text').focus();
  };
  reader.onerror = function () { $('send-err').textContent = 'Không đọc được file này.'; };
  reader.readAsDataURL(file);
}
function takeImage(file) {
  if (!file || !/^image[/](png|jpeg|gif|webp)$/.test(file.type)) { $('send-err').textContent = 'Chỉ gửi được ảnh png, jpg, gif, webp.'; return; }
  var reader = new FileReader();
  reader.onload = function () {
    var img = new Image();
    img.onload = function () {
      var w = img.naturalWidth, h = img.naturalHeight, data = reader.result;
      // Ảnh quá to (ảnh chụp màn hình Retina, ảnh máy ảnh) thì thu nhỏ thành jpg cho nhẹ. Gif giữ nguyên để còn chuyển động.
      var big = Math.max(w, h) > IMG_MAX_SIDE || file.size > 3 * 1024 * 1024;
      if (big && file.type !== 'image/gif') {
        var k = Math.min(1, IMG_MAX_SIDE / Math.max(w, h));
        var cv = document.createElement('canvas');
        cv.width = Math.round(w * k); cv.height = Math.round(h * k);
        var ctx = cv.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
        ctx.drawImage(img, 0, 0, cv.width, cv.height);
        data = cv.toDataURL('image/jpeg', 0.9); w = cv.width; h = cv.height;
      }
      if (data.length > 13 * 1024 * 1024) { $('send-err').textContent = 'Ảnh quá lớn (tối đa 10MB).'; return; }
      pendingImg = { data: data, width: w, height: h }; pendingFile = null;
      $('file-ic').hidden = true; $('img-thumb').hidden = false;
      $('img-thumb').src = data;
      $('img-info').textContent = 'Ảnh ' + w + '×' + h + ' · ' + Math.round(data.length * 0.75 / 1024) + ' KB. Gõ chú thích nếu muốn, rồi bấm Gửi.';
      $('img-preview').hidden = false;
      $('send-err').textContent = '';
      $('text').focus();
    };
    img.onerror = function () { $('send-err').textContent = 'Không đọc được ảnh này.'; };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}
$('text').addEventListener('paste', function (e) {
  var items = (e.clipboardData && e.clipboardData.items) || [];
  for (var i = 0; i < items.length; i++) {
    if (items[i].kind === 'file' && items[i].type.indexOf('image/') === 0) {
      e.preventDefault();
      takeImage(items[i].getAsFile());
      return;
    }
  }
});
$('composer').addEventListener('dragover', function (e) { e.preventDefault(); });
$('composer').addEventListener('drop', function (e) {
  var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) { e.preventDefault(); takeAny(f); }
});
$('b-img').onclick = function () { $('img-file').click(); };
$('img-file').onchange = function () { takeAny($('img-file').files[0]); };
$('b-img-clear').onclick = clearImg;
async function send() {
  var text = $('text').value.trim();
  if (!current || (!text && !pendingImg && !pendingFile)) return;
  $('send-err').textContent = '';
  if (!pendingImg && !pendingFile) {
    // Tin chữ: xoá ô soạn + hiện tin ngay, không chờ Zalo trả lời (mất 1–3 giây).
    var path = curPath('/send'), p = { key: current.acc + '|' + current.tid, text: text };
    pendingOut.push(p);
    $('text').value = '';
    growText();
    $('suggestion').className = '';
    scrollNext = true;
    if (currentData) renderChat();
    var rt = await api(path, 'POST', { text: text });
    pendingOut = pendingOut.filter(function (x) { return x !== p; });
    if (rt.ok) {
      if (current && p.key === current.acc + '|' + current.tid) { scrollNext = true; await refreshCurrent(false); }
      refreshThreads();
    } else {
      if (current && p.key === current.acc + '|' + current.tid) {
        if (!$('text').value.trim()) { $('text').value = text; growText(); }
        if (currentData) renderChat();
      }
      var w = rt.retryAfterMs ? ' (thử lại sau ' + Math.ceil(rt.retryAfterMs / 1000) + 's)' : '';
      $('send-err').textContent = 'Không gửi được: ' + (rt.reason || rt.error || rt._status) + w + ' — tin đã đưa lại vào ô soạn.';
    }
    return;
  }
  $('b-send').disabled = true;
  $('b-send').classList.add('busy');
  var r = pendingImg ?
    await api(curPath('/send-image'), 'POST', { image: pendingImg.data, width: pendingImg.width, height: pendingImg.height, text: text }) :
    pendingFile ?
    await api(curPath('/send-file'), 'POST', { name: pendingFile.name, data: pendingFile.data, text: text }) :
    await api(curPath('/send'), 'POST', { text: text });
  $('b-send').disabled = false;
  $('b-send').classList.remove('busy');
  if (r.ok) {
    clearImg();
    $('text').value = '';
    growText();
    $('suggestion').className = '';
    await refreshCurrent(false);
    $('msgs').scrollTop = $('msgs').scrollHeight;
    refreshThreads();
  } else {
    var wait = r.retryAfterMs ? ' (thử lại sau ' + Math.ceil(r.retryAfterMs / 1000) + 's)' : '';
    $('send-err').textContent = 'Không gửi được: ' + (r.reason || r.error || r._status) + wait;
  }
}
$('b-send').onclick = send;
$('text').onkeydown = function (e) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
};
$('b-suggest').onclick = async function () {
  if (!current) return;
  var btn = $('b-suggest');
  btn.disabled = true;
  var box = $('suggestion');
  box.className = 'show'; box.textContent = 'AI đang soạn nháp…';
  var r = await api(curPath('/suggest'), 'POST');
  btn.disabled = false;
  if (!r.ok) { box.textContent = 'AI lỗi: ' + (r.error || r._status); return; }
  if (r.action === 'reply' && r.reply) {
    $('text').value = r.reply;
    growText();
    $('text').focus();
    box.textContent = 'Đã điền nháp vào ô nhập, sửa rồi bấm Gửi. (' + r.reason + ')';
  } else {
    box.textContent = (r.action === 'handoff' ? 'AI nghĩ nên để người trả lời: ' : 'AI thấy không cần trả lời: ') + r.reason;
  }
};

// ── Cài đặt / ghi chú ──
$('c-auto').onchange = async function (e) {
  var r = await api(curPath('/settings'), 'POST', { autoReply: e.target.checked });
  if (r.ok) { currentData.settings = r.settings; refreshThreads(); }
};
$('b-clear-human').onclick = async function () {
  var r = await api(curPath('/settings'), 'POST', { needsHuman: false });
  if (r.ok) { currentData.settings = r.settings; renderChat(); renderSide(false); refreshThreads(); }
};
$('b-refresh-notes').onclick = async function () {
  var btn = $('b-refresh-notes');
  btn.disabled = true;
  $('ai-notes').innerHTML = '<span class="muted">AI đang đọc hội thoại…</span>';
  var r = await api(curPath('/refresh-notes'), 'POST');
  btn.disabled = false;
  if (r.ok) { currentData.notes = r.notes; renderSide(false); }
  else $('ai-notes').textContent = 'AI lỗi: ' + (r.error || r._status);
};
$('b-save-manual').onclick = async function () {
  var r = await api(curPath('/notes'), 'PUT', { manual: $('manual').value });
  $('manual-status').textContent = r.ok ? 'Đã lưu ' + new Date().toLocaleTimeString('vi-VN') : 'Lưu lỗi';
  if (r.ok) currentData.notes = r.notes;
};
function closeSide() { $('app').classList.remove('notes-open'); }
$('b-notes-toggle').onclick = function () { $('app').classList.toggle('notes-open'); };
$('b-side-close').onclick = closeSide;
$('scrim').onclick = closeSide;
$('back').onclick = function () {
  $('app').classList.remove('in-chat'); current = null; currentData = null;
  history.replaceState(null, '', location.pathname); renderThreads(); homeKey = ''; refreshHome();
};

// ── Bộ nhớ dự án ──
var HEALTH = { on: 'đúng tiến độ', cham: 'có việc trễ', vuong: 'đang vướng', chua_ro: 'chưa rõ' };
var STATUS = { open: 'đang làm', done: 'xong', blocked: 'vướng', dropped: 'bỏ' };
var projData = null;     // /api/projects
var projAll = false;
function todayIso() { return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }); }
function fmtDue(iso) { return iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : ''; }
function pad2(n) { n = String(n); return n.length < 2 ? '0' + n : n; }
// "5/10", "05/10/2026", "2026-10-05" → "2026-10-05"; rỗng → null; sai → undefined.
function parseDue(s) {
  s = String(s || '').trim();
  if (!s) return null;
  if (s.length === 10 && s.charAt(4) === '-') return s;
  var p = s.split('/');
  if (p.length < 2) return undefined;
  var d = Number(p[0]), m = Number(p[1]), y = p[2] ? Number(p[2]) : new Date().getFullYear();
  if (y < 100) y += 2000;
  if (!(d >= 1 && d <= 31 && m >= 1 && m <= 12 && y > 2000)) return undefined;
  return y + '-' + pad2(m) + '-' + pad2(d);
}
function isLate(it) { return it.due && (it.status === 'open' || it.status === 'blocked') && it.due < todayIso(); }
function itemHtml(it, withProject) {
  var meta = [];
  if (withProject) meta.push('<span class="proj">' + esc(it.projectName || 'Nhóm') + '</span>');
  if (it.due) meta.push('<span class="due">hạn ' + fmtDue(it.due) + (isLate(it) ? ' · trễ' : '') + '</span>');
  if (it.status === 'blocked' || it.status === 'dropped') meta.push(STATUS[it.status]);
  if (it.progress) meta.push(esc(it.progress));
  var cls = 'it' + (it.status === 'done' || it.status === 'dropped' ? ' done' : '') + (isLate(it) ? ' late' : '');
  return '<div class="' + cls + '" data-item="' + it.id + '" title="' + esc(it.source || '') + '">' +
    (it.kind === 'task' ? '<input type="checkbox" data-act="done"' + (it.status === 'done' ? ' checked' : '') + '>' : '') +
    '<div class="it-body"><div class="it-title">' + esc(it.title) + '</div>' +
    (meta.length ? '<div class="it-meta">' + meta.join(' · ') + '</div>' : '') + '</div>' +
    '<button class="edit" data-act="edit">Sửa</button></div>';
}
// Gom việc theo người nhận; "Chưa ai nhận" xuống cuối.
function byOwner(items) {
  var groups = {}, order = [];
  items.forEach(function (it) {
    var k = it.ownerName || '';
    if (!groups[k]) { groups[k] = []; order.push(k); }
    groups[k].push(it);
  });
  order.sort(function (a, b) { return a === '' ? 1 : b === '' ? -1 : groups[b].length - groups[a].length; });
  return order.map(function (k) { return { owner: k, items: groups[k] }; });
}
function findItem(id) {
  var pools = [];
  if (currentData && currentData.project && currentData.project.items) pools.push(currentData.project.items);
  if (projData && projData.items) pools.push(projData.items);
  for (var i = 0; i < pools.length; i++) for (var j = 0; j < pools[i].length; j++) if (pools[i][j].id === id) return pools[i][j];
  return null;
}
async function onItemClick(e) {
  var row = e.target.closest('[data-item]');
  var act = e.target.getAttribute('data-act');
  if (!row || !act) return;
  var it = findItem(Number(row.getAttribute('data-item')));
  if (!it) return;
  var patch = null;
  if (act === 'done') patch = { status: e.target.checked ? 'done' : 'open' };
  else if (act === 'edit') {
    var title = prompt('Việc', it.title);
    if (title === null) return;
    var owner = prompt('Người nhận (để trống = chưa ai nhận)', it.ownerName || '');
    if (owner === null) return;
    var dueRaw = prompt('Hạn (vd 15/10, để trống = không có hạn)', it.due ? fmtDue(it.due) + '/' + it.due.slice(0, 4) : '');
    if (dueRaw === null) return;
    var due = parseDue(dueRaw);
    if (due === undefined) { alert('Không hiểu ngày "' + dueRaw + '". Viết dạng 15/10 hoặc 15/10/2026.'); return; }
    var st = prompt('Tình trạng: đang làm / xong / vướng / bỏ', STATUS[it.status] || 'đang làm');
    if (st === null) return;
    var status = it.status;
    for (var k in STATUS) if (STATUS[k] === st.trim().toLowerCase()) status = k;
    patch = { title: title, ownerName: owner, due: due, status: status };
  }
  if (!patch) return;
  var r = await api('/api/project-items/' + it.id, 'PATCH', patch);
  if (!r.ok) { alert('Không lưu được: ' + (r.error || r._status)); return; }
  if (view === 'projects') refreshProjects();
  if (current) refreshCurrent(false);
}
$('proj-tasks').onclick = onItemClick;
$('proj-decisions').onclick = onItemClick;
$('proj-owners').onclick = onItemClick;

function renderProject(includeManual) {
  var isGroup = currentData.thread.threadType === 'group';
  $('side-title').textContent = isGroup ? 'Dự án' : 'Hồ sơ khách';
  $('notes-sect').hidden = isGroup;
  $('rel-sect').hidden = isGroup;
  if (!isGroup && includeManual) loadRel();
  $('manual-sect').hidden = isGroup;
  $('proj-sect').hidden = !isGroup;
  var p = isGroup ? currentData.project : null;
  var on = !!(p && p.enabled);
  ['proj-tasks-sect', 'proj-mem-sect', 'proj-log-sect', 'proj-dec-sect', 'proj-note-sect'].forEach(function (id) { $(id).hidden = !on; });
  $('deal-sect').hidden = !(on && ov && ov.tryoh);
  if (on && ov && ov.tryoh && includeManual) loadDeals();
  if (!isGroup) return;
  var aiOn = !!(ov && ov.ai && ov.ai.enabled);
  $('proj-off').hidden = on;
  $('proj-on').hidden = !on;
  $('b-proj-on').disabled = !aiOn;
  $('b-proj-on').title = aiOn ? '' : 'Đặt ANTHROPIC_API_KEY để AI đọc nhóm';
  if (!on) return;
  $('proj-health').textContent = HEALTH[p.health] || p.health;
  $('proj-health').className = 'health ' + p.health;
  $('proj-summary').textContent = p.summary || (p.aiUpdatedAt ? '' : 'AI đang đọc nhóm lần đầu…');
  $('proj-risks').innerHTML = p.risks && p.risks.length ? '<div class="k">Rủi ro / đang kẹt</div>' + list(p.risks) : '';
  $('proj-meta').textContent = (p.aiUpdatedAt ? 'AI đọc lúc ' + new Date(p.aiUpdatedAt).toLocaleString('vi-VN') : 'Chưa đọc') +
    (p.pending ? ' · ' + p.pending + ' tin mới chưa đọc' : '');
  var tasks = p.items.filter(function (i) { return i.kind === 'task'; });
  var decs = p.items.filter(function (i) { return i.kind === 'decision'; });
  $('proj-tasks').innerHTML = tasks.length ? byOwner(tasks).map(function (g) {
    var open = g.items.filter(function (i) { return i.status === 'open' || i.status === 'blocked'; }).length;
    return '<div class="grp"><span>' + esc(g.owner || 'Chưa ai nhận') + '</span><span>' + open + ' đang mở</span></div>' +
      g.items.map(function (i) { return itemHtml(i, false); }).join('');
  }).join('') : '<div class="muted">Chưa có việc nào. AI sẽ ghi khi có người nhận việc trong nhóm.</div>';
  $('proj-decisions').innerHTML = decs.length ? decs.map(function (i) { return itemHtml(i, false); }).join('') : '<div class="muted">—</div>';
  if (includeManual) { $('proj-manual').value = p.manual || ''; $('proj-manual-status').textContent = ''; }
  $('proj-members').innerHTML = (p.members || []).length ? p.members.map(memberHtml).join('') :
    '<div class="muted">Chưa có. Bấm nút làm mới để lấy danh sách thành viên từ Zalo.</div>';
  $('proj-log').innerHTML = logHtml(p.log || []);
}
var SIDE = { noi_bo: 'nội bộ', khach: 'khách', doi_tac: 'đối tác' };
function contactHtml(m) {
  var parts = [];
  if (m.phone) parts.push('<a href="tel:' + esc(m.phone) + '">' + esc(m.phone) + '</a>');
  if (m.zaloPhone && m.zaloPhone !== m.phone) parts.push('<a href="tel:' + esc(m.zaloPhone) + '">' + esc(m.zaloPhone) + '</a> (Zalo)');
  if (m.email) parts.push('<a href="mailto:' + esc(m.email) + '">' + esc(m.email) + '</a>');
  return parts.join(' · ');
}
function memberHtml(m) {
  var who = m.name || m.zaloName || 'Không tên';
  var chips = '';
  if (m.isStaff) chips += '<span class="chip">sale</span>';
  else if (SIDE[m.side]) chips += '<span class="chip' + (m.side === 'khach' ? ' inv' : '') + '">' + SIDE[m.side] + '</span>';
  if (m.isAdmin) chips += '<span class="chip">trưởng/phó nhóm</span>';
  if (m.uid.indexOf('ten:') === 0) chips += '<span class="chip">ngoài nhóm</span>';
  var sub = [m.role, m.org].filter(Boolean).map(esc).join(' · ');
  var contact = contactHtml(m);
  var extra = [];
  if (m.openTasks) extra.push(m.openTasks + ' việc mở');
  if (m.friendOf && m.friendOf.length) extra.push('bạn Zalo của ' + esc(m.friendOf.join(', ')));
  if (m.note) extra.push(esc(m.note));
  return '<div class="mem" data-uid="' + esc(m.uid) + '">' + avatar(m.avatar, who) +
    '<div class="mem-body"><div class="mem-name">' + esc(who) + chips + '</div>' +
    (sub ? '<div class="mem-sub">' + sub + '</div>' : '') +
    (contact ? '<div class="mem-sub">' + contact + '</div>' : '') +
    (extra.length ? '<div class="mem-sub" style="color:var(--hollow)">' + extra.join(' · ') + '</div>' : '') +
    '</div><button class="edit" data-act="edit-mem">Sửa</button></div>';
}
function logHtml(log) {
  if (!log.length) return '<div class="muted">Chưa có. AI ghi lại các sự kiện chính mỗi lần đọc nhóm.</div>';
  var html = '', day = '';
  log.forEach(function (e) {
    if (e.day !== day) {
      if (day) html += '</ul>';
      day = e.day;
      var d = new Date(day + 'T12:00:00');
      html += '<div class="log-day">' + esc(d.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })) + '</div><ul class="log">';
    }
    html += '<li>' + esc(e.text) + '</li>';
  });
  return html + '</ul>';
}
$('b-log-more').onclick = function () {
  var el = $('proj-log');
  el.classList.toggle('clip');
  $('b-log-more').textContent = el.classList.contains('clip') ? 'Xem hết' : 'Thu gọn';
};
// Sửa / thêm một người: hỏi lần lượt, bấm Huỷ ở bước nào cũng dừng.
function askMember(m) {
  var out = {};
  var steps = [
    ['name', 'Tên', m ? (m.name || m.zaloName) : ''],
    ['side', 'Bên: nội bộ / khách / đối tác', m && SIDE[m.side] ? SIDE[m.side] : ''],
    ['role', 'Vai trò trong dự án (vd kế toán, trưởng phòng mua hàng)', m ? m.role : ''],
    ['org', 'Công ty / phòng ban', m ? m.org : ''],
    ['phone', 'Số điện thoại', m ? m.phone : ''],
    ['email', 'Email', m ? m.email : ''],
    ['note', 'Ghi chú (vd: chỉ gọi giờ hành chính, thích nhắn Zalo)', m ? m.note : '']
  ];
  for (var i = 0; i < steps.length; i++) {
    var v = prompt(steps[i][1], steps[i][2] || '');
    if (v === null) return null;
    out[steps[i][0]] = v;
  }
  var sideKey = '';
  for (var k in SIDE) if (SIDE[k] === out.side.trim().toLowerCase()) sideKey = k;
  out.side = sideKey;
  return out;
}
$('proj-members').onclick = async function (e) {
  var row = e.target.closest('[data-uid]');
  if (!row || e.target.getAttribute('data-act') !== 'edit-mem') return;
  var uid = row.getAttribute('data-uid');
  var m = (currentData.project.members || []).filter(function (x) { return x.uid === uid; })[0];
  var patch = askMember(m);
  if (!patch) return;
  patch.uid = uid;
  var r = await api(groupPath('/members'), 'POST', patch);
  if (!r.ok) { alert('Không lưu được: ' + (r.error || r._status)); return; }
  currentData.project = r.project; renderSide(false);
};
$('b-mem-add').onclick = async function () {
  var patch = askMember(null);
  if (!patch || !patch.name.trim()) return;
  var r = await api(groupPath('/members'), 'POST', patch);
  if (!r.ok) { alert('Không thêm được: ' + (r.error || r._status)); return; }
  currentData.project = r.project; renderSide(false);
};
$('b-mem-sync').onclick = async function () {
  $('b-mem-sync').disabled = true;
  var r = await api(groupPath('/sync-members'), 'POST');
  $('b-mem-sync').disabled = false;
  if (!r.ok) alert(r.error || 'Không lấy được danh sách thành viên');
  if (r.project) { currentData.project = r.project; renderSide(false); }
};
function groupPath(suffix) { return '/api/projects/' + encodeURIComponent(current.tid) + (suffix || ''); }
var STAGE = { lead: 'Tiềm năng', qualified: 'Đã xác định nhu cầu', proposal_sent: 'Đã gửi đề xuất', negotiation: 'Đàm phán', won: 'Đã chốt', closed_won: 'Đã chốt', lost: 'Mất', closed_lost: 'Mất' };
function money(n, cur) {
  if (n == null || n === '') return '—';
  var v = Number(n);
  if (!isFinite(v)) return esc(n);
  if (cur && cur !== 'VND') return v.toLocaleString('vi-VN') + ' ' + esc(cur);
  if (Math.abs(v) >= 1e9) return (Math.round(v / 1e7) / 100).toLocaleString('vi-VN') + ' tỷ';
  if (Math.abs(v) >= 1e6) return (Math.round(v / 1e5) / 10).toLocaleString('vi-VN') + ' tr';
  return v.toLocaleString('vi-VN') + 'đ';
}
function dealHtml(d, linked) {
  var sub = [STAGE[d.stage] || d.stage, d.package_label || d.package, d.expected_close_date ? 'dự kiến chốt ' + String(d.expected_close_date).slice(0, 10).split('-').reverse().join('/') : ''].filter(Boolean).map(esc).join(' · ');
  return '<div class="deal" data-deal="' + esc(d.deal_id) + '"><div class="top"><span class="nm">' + esc(d.title) + '</span><span class="val">' + money(d.value, d.currency) + '</span></div>' +
    '<div class="sub">' + sub + '</div>' +
    (d.warnings || []).map(function (w) { return '<div class="warn">⚠ ' + esc(w) + '</div>'; }).join('') +
    '<div class="acts">' + (linked ? '<button data-pnl="' + esc(d.deal_id) + '">Lãi lỗ</button><button data-unlink="' + esc(d.deal_id) + '">Gỡ</button>' :
      '<button data-link="' + esc(d.deal_id) + '">Gắn vào nhóm</button>') + '</div><div class="pnl"></div></div>';
}
function renderDeals(r) {
  if (!r.enabled) { $('deal-linked').innerHTML = '<div class="muted">Chưa bật đọc TryOh (cần AI_BACKEND=claude-code và connector TryOh trên claude.ai).</div>'; return; }
  $('deal-linked').innerHTML = r.linked.length ? r.linked.map(function (d) { return dealHtml(d, true); }).join('') :
    '<div class="muted">Nhóm này chưa gắn deal nào.</div>';
  $('deal-sugg').innerHTML = r.suggestions.length ? '<div class="k" style="margin-top:8px">Có thể là deal của nhóm này</div>' +
    r.suggestions.map(function (d) { return dealHtml(d, false); }).join('') : '';
  var have = {};
  r.linked.forEach(function (d) { have[d.deal_id] = 1; });
  fillSelect($('deal-pick'), 'Chọn deal để gắn…', r.deals.filter(function (d) { return !have[d.deal_id]; }).map(function (d) {
    return [d.deal_id, d.title + ' (' + (STAGE[d.stage] || d.stage) + ')'];
  }));
  $('deal-meta').textContent = (r.refreshing ? 'Đang đọc TryOh… ' : '') + (r.at ? 'Đọc TryOh lúc ' + new Date(r.at).toLocaleString('vi-VN') + ' · ' + r.deals.length + ' deal bạn được xem' : 'Chưa đọc TryOh lần nào') +
    (r.error ? ' · Lỗi lần trước: ' + r.error : '');
}
function pnlHtml(p) {
  if (!p) return '';
  if (p.revenue === undefined) return '<pre>' + esc(JSON.stringify(p, null, 1)) + '</pre>';
  var rows = [['Doanh thu', money(p.revenue) + (p.revenue_source ? ' (' + esc(p.revenue_source) + ')' : '')], ['Chi phí', money(p.cost_total)],
    ['Lãi', money(p.margin) + (p.margin_pct != null ? ' · ' + p.margin_pct + '%' : '')], ['Đã trả NCC / còn nợ', money(p.paid) + ' / ' + money(p.unpaid)],
    ['Độ chắc', (p.confidence_pct || 0) + '%' + (p.is_final ? ' · đã chốt sổ' : '')]];
  return '<div class="k" style="margin-top:6px">Lãi lỗ</div>' + rows.map(function (x) { return '<div class="sub">' + x[0] + ': <b style="color:var(--ink)">' + x[1] + '</b></div>'; }).join('') +
    (p.warning ? '<div class="warn">⚠ ' + esc(p.warning) + '</div>' : '');
}
function projHtml(p) {
  if (!p) return '';
  if (p.so_project === undefined) return '<pre>' + esc(JSON.stringify(p, null, 1)) + '</pre>';
  return '<div class="k" style="margin-top:6px">Thực thi trên TryOh</div><div class="sub">' + p.so_project + ' project</div>' +
    (p.canh_bao ? '<div class="warn">⚠ ' + esc(p.canh_bao) + '</div>' : '');
}
async function loadDeals() {
  var tid = current && current.tid;
  var r = await api(groupPath('/deals'));
  if (!current || current.tid !== tid || !r.ok) return;
  renderDeals(r);
}
async function linkDealUi(id, on) {
  if (!id) return;
  var r = await api(groupPath('/deals'), 'POST', { dealId: id, on: on });
  if (!r.ok) { alert(r.error || 'Không gắn được'); return; }
  renderDeals(r);
}
$('deal-sect').onclick = async function (e) {
  var b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.link) linkDealUi(b.dataset.link, true);
  else if (b.dataset.unlink) { if (confirm('Gỡ deal này khỏi nhóm? (Không đụng gì trên TryOh)')) linkDealUi(b.dataset.unlink, false); }
  else if (b.dataset.pnl) {
    var box = b.closest('.deal').querySelector('.pnl');
    if (box.innerHTML) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="muted" style="margin-top:6px">Đang hỏi TryOh…</div>';
    var r = await api('/api/tryoh/deal/' + b.dataset.pnl);
    if (!r.ok || r.error) { box.innerHTML = '<div class="muted" style="margin-top:6px">' + esc(r.error || 'Không đọc được') + '</div>'; return; }
    box.innerHTML = pnlHtml(r.pnl) + projHtml(r.projects);
  }
};
$('b-deal-link').onclick = function () { linkDealUi($('deal-pick').value, true); };
$('b-deal-refresh').onclick = async function () {
  $('b-deal-refresh').disabled = true;
  var r = await api('/api/tryoh/refresh', 'POST');
  if (!r.ok && r._status !== 409) alert(r.error || 'Không đọc lại được');
  $('deal-meta').textContent = 'Đang đọc TryOh, mất khoảng 1 phút…';
  var tries = 0;
  var t = setInterval(async function () {
    tries++;
    var s = await api('/api/tryoh');
    if ((s.ok && !s.refreshing) || tries > 40) { clearInterval(t); $('b-deal-refresh').disabled = false; loadDeals(); }
  }, 5000);
};
$('b-proj-on').onclick = async function () {
  $('b-proj-on').disabled = true;
  var r = await api(groupPath(), 'POST', { enabled: true });
  $('b-proj-on').disabled = false;
  if (!r.ok) { alert('Không bật được: ' + (r.error || r._status)); return; }
  currentData.project = r.project; renderSide(true);
};
$('b-proj-off').onclick = async function () {
  if (!confirm('Ngừng theo dõi nhóm này? Sổ việc vẫn được giữ, chỉ là AI thôi đọc tin mới.')) return;
  var r = await api(groupPath(), 'POST', { enabled: false });
  if (r.ok) { currentData.project = r.project; renderSide(true); }
};
$('b-proj-refresh').onclick = async function () {
  var btn = $('b-proj-refresh');
  btn.disabled = true;
  $('proj-meta').textContent = 'AI đang đọc tin mới…';
  var r = await api(groupPath('/refresh'), 'POST');
  btn.disabled = false;
  if (r.ok) { currentData.project = r.project; renderSide(false); }
  else $('proj-meta').textContent = 'AI lỗi: ' + (r.error || r._status);
};
$('b-proj-save').onclick = async function () {
  var r = await api(groupPath(), 'POST', { manual: $('proj-manual').value });
  $('proj-manual-status').textContent = r.ok ? 'Đã lưu ' + new Date().toLocaleTimeString('vi-VN') : 'Lưu lỗi';
};
$('b-remind').onclick = async function () {
  var box = $('remind-box');
  if (!box.hidden) { box.hidden = true; return; }
  var r = await api(groupPath('/remind'));
  if (!r.ok) { alert('Không soạn được: ' + (r.error || r._status)); return; }
  box.hidden = false;
  $('remind-text').value = r.text || '';
  $('remind-from').innerHTML = r.senders.length ? r.senders.map(function (x) {
    return '<option value="' + x.id + '"' + (x.id === current.acc ? ' selected' : '') + '>Gửi dưới tên ' + esc(x.label) + '</option>';
  }).join('') : '<option value="">Không sale nào trong nhóm đang kết nối</option>';
  $('b-remind-send').disabled = !r.inboxSend || !r.senders.length;
  $('b-remind-send').title = r.inboxSend ? '' : 'Inbox đang chỉ xem (INBOX_SEND=false): sao chép rồi gửi từ điện thoại';
  $('remind-status').textContent = r.text ? 'Nháp từ sổ việc: việc trễ, tới hạn trong 2 ngày, đang vướng. Sửa thoải mái trước khi gửi.' :
    'Không có việc trễ, sắp tới hạn hay đang vướng. Có thể tự viết tin nhắc.';
};
$('b-remind-close').onclick = function () { $('remind-box').hidden = true; };
$('b-remind-copy').onclick = async function () {
  try { await navigator.clipboard.writeText($('remind-text').value); $('remind-status').textContent = 'Đã sao chép.'; }
  catch (e) { $('remind-text').select(); $('remind-status').textContent = 'Không sao chép tự động được, bấm Ctrl/Cmd+C.'; }
};
$('b-remind-send').onclick = async function () {
  var text = $('remind-text').value.trim();
  if (!text) return;
  var from = $('remind-from');
  if (!confirm('Gửi tin nhắc này vào nhóm, dưới tên ' + from.options[from.selectedIndex].text.replace('Gửi dưới tên ', '') + '? Mọi người trong nhóm (cả khách) sẽ đọc được.')) return;
  var btn = $('b-remind-send');
  btn.disabled = true;
  var r = await api(groupPath('/remind'), 'POST', { text: text, accountId: Number(from.value) });
  btn.disabled = false;
  if (r.ok) { $('remind-box').hidden = true; refreshCurrent(true); }
  else $('remind-status').textContent = 'Chưa gửi được: ' + (r.reason || r.error || r._status);
};
$('b-proj-add').onclick = async function () {
  var title = prompt('Việc cần làm');
  if (!title) return;
  var owner = prompt('Ai nhận? (để trống = chưa ai nhận)', '');
  if (owner === null) return;
  var dueRaw = prompt('Hạn (vd 15/10, để trống = không có hạn)', '');
  if (dueRaw === null) return;
  var due = parseDue(dueRaw);
  if (due === undefined) { alert('Không hiểu ngày "' + dueRaw + '".'); return; }
  var r = await api(groupPath('/items'), 'POST', { title: title, ownerName: owner, due: due });
  if (!r.ok) { alert('Không thêm được: ' + (r.error || r._status)); return; }
  refreshCurrent(false);
};

// Trang tổng: mọi dự án, việc theo người.
function showProjects() {
  view = 'projects';
  $('hunt-view').hidden = true; $('b-hunt').classList.remove('active'); hideMemory();
  $('mail-view').hidden = true; $('b-mail').classList.remove('active'); $('b-cal').classList.remove('active');
  $('projects-view').hidden = false;
  $('overview').hidden = true;
  $('chat-head').hidden = true; $('msgs').hidden = true; $('composer').hidden = true; $('readonly').hidden = true;
  $('b-projects').classList.add('active');
  $('b-overview').classList.remove('active');
  $('app').classList.add('in-chat', 'ov-mode');
  history.replaceState(null, '', '#projects');
  refreshSites();
  refreshProjects();
}
$('b-projects').onclick = function () { if (view === 'projects') showChat(); else showProjects(); };
$('pf-owner').onchange = refreshProjects;
$('pf-proj').onchange = refreshProjects;
$('pf-all').onclick = function () { projAll = !projAll; $('pf-all').classList.toggle('on', projAll); refreshProjects(); };
function fillSelect(sel, first, opts) {
  var key = JSON.stringify(opts);
  if (sel.getAttribute('data-key') === key) return;
  sel.setAttribute('data-key', key);
  var cur = sel.value;
  sel.innerHTML = '<option value="">' + esc(first) + '</option>' + opts.map(function (o) {
    return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>';
  }).join('');
  sel.value = cur;
}
var dirTimer = null;
$('dir-q').oninput = function () { clearTimeout(dirTimer); dirTimer = setTimeout(refreshDirectory, 300); };
async function refreshDirectory() {
  var r;
  try { r = await api('/api/project-members?q=' + encodeURIComponent($('dir-q').value.trim())); } catch (e) { return; }
  if (!r.ok) return;
  // Một người ở nhiều dự án: gộp thành một dòng, liệt kê các dự án.
  var byUid = {}, order = [];
  (r.members || []).forEach(function (m) {
    var k = m.uid.indexOf('ten:') === 0 ? m.uid + '|' + m.groupId : m.uid;
    if (!byUid[k]) { byUid[k] = { m: m, projects: [] }; order.push(k); }
    var cur = byUid[k].m;
    ['role', 'org', 'phone', 'email', 'side'].forEach(function (f) { if (!cur[f] && m[f]) cur[f] = m[f]; });
    byUid[k].projects.push(m);
  });
  $('dir-body').innerHTML = order.length ? order.map(function (k) {
    var g = byUid[k], m = g.m;
    var side = m.isStaff ? 'sale' : (SIDE[m.side] || '');
    return '<tr><td><div class="nm">' + esc(m.name || m.zaloName || 'Không tên') + '</div>' + (m.note ? '<div class="muted">' + esc(m.note) + '</div>' : '') + '</td>' +
      '<td>' + [side, m.role, m.org].filter(Boolean).map(esc).join(' · ') + '</td>' +
      '<td>' + (contactHtml(m) || '<span class="muted">—</span>') + '</td>' +
      '<td>' + esc((m.friendOf || []).join(', ')) + '</td>' +
      '<td>' + g.projects.map(function (x) {
        var p = (projData && projData.projects || []).filter(function (pp) { return pp.groupId === x.groupId; })[0];
        return p && p.accountId ? '<a href="#" class="waitlink" data-open="' + p.accountId + '" data-gid="' + esc(x.groupId) + '">' + esc(x.projectName) + '</a>' : esc(x.projectName);
      }).join(', ') + '</td></tr>';
  }).join('') : '<tr><td colspan="5" class="muted">Không có ai khớp.</td></tr>';
}
$('dir-body').onclick = function (e) {
  var b = e.target.closest('[data-open]');
  if (!b) return;
  e.preventDefault();
  openThread(Number(b.getAttribute('data-open')), b.getAttribute('data-gid'));
};
async function refreshProjects() {
  var params = [];
  if ($('pf-owner').value) params.push('owner=' + encodeURIComponent($('pf-owner').value));
  if ($('pf-proj').value) params.push('group=' + encodeURIComponent($('pf-proj').value));
  if (projAll) params.push('status=all');
  var a, b;
  try {
    a = await api('/api/projects');
    b = await api('/api/project-items' + (params.length ? '?' + params.join('&') : ''));
  } catch (e) { return; }
  if (!a.ok || !b.ok) return;
  var t = ov && ov.tryoh ? await api('/api/tryoh').catch(function () { return {}; }) : {};
  projData = { projects: a.projects || [], owners: a.owners || [], items: b.items || [], aiEnabled: a.aiEnabled, links: t.links || [] };
  renderProjects();
  refreshDirectory();
  refreshDigestInfo();
  refreshReport();
}
// ── Tìm mặt bằng: bảng đầu tab Dự án (hỗ trợ lọc riêng Chung cư · Tòa nhà) ──
var SITE_STAGE = { chua: 'Chưa liên hệ', da_gui: 'Đã gửi đề xuất', da_noi: 'Đã nói chuyện', co_gia: 'Có giá', khao_sat: 'Hẹn khảo sát', chot: 'Chốt đặt máy', bo: 'Bỏ' };
var SITE_KIND = { chung_cu: 'Chung cư', toa_nha: 'Tòa nhà VP', tttm: 'TTTM', rap: 'Rạp', retail: 'Cửa hàng', khac: 'Khác' };
var SITE_LOG = { goi: 'Đã gọi', zalo: 'Đã nhắn Zalo', email: 'Đã email', gap: 'Đã gặp', ghi_chu: 'Ghi chú' };
var sites = [], goals = [], siteFilter = '', siteKindFilter = '', siteOpen = null, goalEdit = null;
function isBuildingKind(k) { return k === 'chung_cu' || k === 'toa_nha'; }
function openSitesView(kindFilter, openNew) {
  siteKindFilter = kindFilter || '';
  siteFilter = '';
  siteOpen = openNew ? 0 : null;
  showProjects();
  if ($('projects-view')) $('projects-view').scrollTop = 0;
  renderSites();
}
function todayVN() { return new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10); }
function dmy(d) { return d ? d.slice(8, 10) + '/' + d.slice(5, 7) : ''; }
async function refreshSites() {
  var r;
  try { r = await api('/api/sites'); } catch (e) { return; }
  if (!r.ok) return;
  sites = r.sites || [];
  goals = r.goals || [];
  renderSites();
}
// Điểm thuộc deal khi ô "Đang tìm cho chiến dịch" chứa tên deal (bỏ dấu, không phân biệt hoa thường).
function fold(t) { return String(t || '').normalize('NFD').replace(/[^a-zA-Z0-9 ]/g, '').toLowerCase(); }
function siteGoals(s) { var f = fold(s.forDeal); return f ? goals.filter(function (g) { return f.indexOf(fold(g.deal)) >= 0; }) : []; }
function daysTo(d) { return Math.round((Date.parse(d) - Date.parse(todayVN())) / 864e5); }
function isActive(s) { return s.stage !== 'chot' && s.stage !== 'bo'; }
function isLateSite(s) { return isActive(s) && s.due && s.due <= todayVN(); }
var STAGE_RANK = ['chot', 'khao_sat', 'co_gia', 'da_noi', 'da_gui', 'chua'];
function renderGoals() {
  var today = todayVN();
  var cards = goals.map(function (g) {
    if (goalEdit === g.id) return '<div class="goal" data-goal-form="' + g.id + '">' + goalForm(g) + '</div>';
    var mine = sites.filter(function (s) { return s.stage !== 'bo' && siteGoals(s).indexOf(g) >= 0; });
    mine.sort(function (a, b) { return STAGE_RANK.indexOf(a.stage) - STAGE_RANK.indexOf(b.stage); });
    var cnt = {}; mine.forEach(function (s) { cnt[s.stage] = (cnt[s.stage] || 0) + 1; });
    var done = cnt.chot || 0, warm = (cnt.khao_sat || 0) + (cnt.co_gia || 0) + (cnt.da_noi || 0);
    var slots = Math.max(g.need, mine.length), bar = '';
    for (var i = 0; i < slots; i++) bar += mine[i] ? '<i class="s-' + mine[i].stage + '" title="' + esc(mine[i].name + ' · ' + (SITE_STAGE[mine[i].stage] || '')) + '"></i>' : '<i class="gap" title="Chưa có điểm"></i>';
    var left = g.by ? daysTo(g.by) : null, short = Math.max(0, g.need - done);
    var hot = left !== null && short > 0 && left <= 14;
    var leftTxt = left === null ? 'chưa đặt hạn' : left < 0 ? 'quá hạn ' + (-left) + ' ngày' : left === 0 ? 'hạn hôm nay' : 'còn ' + left + ' ngày · ' + dmy(g.by);
    var lateN = mine.filter(isLateSite).length;
    return '<div class="goal' + (siteFilter === 'goal:' + g.id ? ' on' : '') + '" data-goal="' + g.id + '">' +
      '<div class="hd"><b>' + esc(g.deal) + '</b><span class="left' + (hot ? ' hot' : '') + '">' + esc(leftTxt) + '</span></div>' +
      (g.note ? '<div class="muted" style="font-size:13px">' + esc(g.note) + '</div>' : '') +
      '<div class="bar">' + bar + '</div>' +
      '<div class="nums">Chốt <b>' + done + '/' + g.need + '</b> · đang nói ' + warm + ' · đã gửi ' + (cnt.da_gui || 0) + ' · chưa liên hệ ' + (cnt.chua || 0) + (mine.length < g.need ? ' · thiếu ' + (g.need - mine.length) + ' điểm trong danh sách' : '') + '</div>' +
      '<div class="urg">' + (lateN ? '<b>' + lateN + ' việc tới hạn</b> · ' : '') + (short ? 'cần chốt thêm ' + short + ' điểm' : 'đủ điểm') +
      ' <a href="#" data-goal-edit="' + g.id + '" class="muted" style="float:right">Sửa</a></div></div>';
  });
  cards.push(goalEdit === 0 ? '<div class="goal" data-goal-form="0">' + goalForm(null) + '</div>' : '<button class="goal-add" data-goal-new>+ Mục tiêu theo deal</button>');
  $('site-goals').innerHTML = cards.join('');
  $('goal-legend').innerHTML = goals.length ? [['chot', 'Chốt'], ['co_gia', 'Có giá / khảo sát'], ['da_noi', 'Đã nói'], ['da_gui', 'Đã gửi'], ['chua', 'Chưa liên hệ']].map(function (x) {
    return '<span><i class="s-' + x[0] + '" style="' + ({ chot: 'background:var(--ink)', co_gia: 'background:var(--ash)', da_noi: 'background:var(--hollow)', da_gui: 'background:var(--edge)', chua: '' })[x[0]] + '"></i>' + x[1] + '</span>';
  }).join('') + '<span><i style="border-style:dashed"></i>Chỗ trống: chưa có điểm</span>' : '';
}
function goalForm(g) {
  g = g || { id: 0, deal: '', need: 10, by: '', note: '' };
  return '<div class="goal-form">' +
    '<input data-g="deal" placeholder="Tên deal (khớp ô chiến dịch của điểm)" value="' + esc(g.deal) + '">' +
    '<input data-g="need" type="number" min="0" title="Số điểm cần" value="' + esc(String(g.need)) + '">' +
    '<input data-g="by" type="date" value="' + esc(g.by || '') + '">' +
    '<input class="wide" data-g="note" placeholder="Ghi chú: vì sao cần, máy gì, đợt nào" value="' + esc(g.note || '') + '">' +
    '<div class="acts">' + (g.id ? '<button class="line" data-goal-act="del">Xoá</button>' : '') +
    '<button class="line" data-goal-act="close">Đóng</button><button class="solid" data-goal-act="save">Lưu</button></div></div>';
}
function renderSites() {
  renderGoals();
  var bldgCnt = sites.filter(function (s) { return s.stage !== 'bo' && isBuildingKind(s.kind); }).length;
  var commCnt = sites.filter(function (s) { return s.stage !== 'bo' && !isBuildingKind(s.kind); }).length;
  var allCnt = sites.filter(function (s) { return s.stage !== 'bo'; }).length;
  if ($('site-kinds')) {
    $('site-kinds').innerHTML =
      '<button data-sk="" class="' + (siteKindFilter === '' ? 'on' : '') + '">Tất cả mặt bằng<b>' + allCnt + '</b></button>' +
      '<button data-sk="buildings" class="' + (siteKindFilter === 'buildings' ? 'on' : '') + '">Chung cư · Tòa nhà VP<b>' + bldgCnt + '</b></button>' +
      '<button data-sk="commercial" class="' + (siteKindFilter === 'commercial' ? 'on' : '') + '">TTTM · Rạp · Retail<b>' + commCnt + '</b></button>';
  }
  var scoped = sites.filter(function (s) {
    if (siteKindFilter === 'buildings') return isBuildingKind(s.kind);
    if (siteKindFilter === 'commercial') return !isBuildingKind(s.kind);
    return true;
  });
  var counts = {}, today = todayVN(), late = 0;
  scoped.forEach(function (s) {
    counts[s.stage] = (counts[s.stage] || 0) + 1;
    if (s.due && s.due <= today && s.stage !== 'chot' && s.stage !== 'bo') late++;
  });
  var btns = '<button data-sf="" class="' + (siteFilter === '' ? 'on' : '') + '">Đang làm<b>' + scoped.filter(function (s) { return s.stage !== 'chot' && s.stage !== 'bo'; }).length + '</b></button>' +
    '<button data-sf="han" class="' + (siteFilter === 'han' ? 'on' : '') + '">Tới hạn hôm nay<b>' + late + '</b></button>';
  Object.keys(SITE_STAGE).forEach(function (k) {
    if (counts[k]) btns += '<button data-sf="' + k + '" class="' + (siteFilter === k ? 'on' : '') + '">' + esc(SITE_STAGE[k]) + '<b>' + counts[k] + '</b></button>';
  });
  $('site-stages').innerHTML = btns;
  var list = scoped.filter(function (s) {
    if (siteFilter === 'han') return s.due && s.due <= today && s.stage !== 'chot' && s.stage !== 'bo';
    if (siteFilter.indexOf('goal:') === 0) { var gid = Number(siteFilter.slice(5)); return s.stage !== 'bo' && siteGoals(s).some(function (g) { return g.id === gid; }); }
    if (siteFilter) return s.stage === siteFilter;
    return s.stage !== 'chot' && s.stage !== 'bo';
  });
  // Gấp lên đầu: tới hạn / quá hạn trước, rồi điểm gắn deal có hạn gần nhất, rồi theo hạn việc.
  function dealBy(s) { var b = siteGoals(s).map(function (g) { return g.by || '9999'; }).sort()[0]; return b || 'zzzz'; }
  list.sort(function (a, b) {
    var la = isLateSite(a) ? 0 : 1, lb = isLateSite(b) ? 0 : 1;
    if (la !== lb) return la - lb;
    var da = dealBy(a), db = dealBy(b);
    if (da !== db) return da < db ? -1 : 1;
    return (a.due || '9999') < (b.due || '9999') ? -1 : (a.due || '9999') > (b.due || '9999') ? 1 : 0;
  });
  var rows = list.map(function (s) {
    var isLate = s.due && s.due <= today && s.stage !== 'chot' && s.stage !== 'bo';
    var tel = s.phone ? s.phone.split(/[,;]/).map(function (p) {
      var n = p.replace(/[^0-9+]/g, '');
      return n.length >= 8 ? '<a href="tel:' + esc(n) + '" onclick="event.stopPropagation()">' + esc(p.trim()) + '</a>' : esc(p.trim());
    }).join(', ') : '';
    var sg = siteGoals(s);
    var html = '<tr class="site' + (s.stage === 'chot' || s.stage === 'bo' ? ' done' : '') + (isLate ? ' hot' : '') + '" data-site="' + s.id + '">' +
      '<td><div class="nm">' + esc(s.name) + '</div><div class="muted">' + [SITE_KIND[s.kind] || s.kind, s.parent ? 'trong ' + s.parent : '', s.area, s.forDeal && !sg.length ? 'cho ' + s.forDeal : ''].filter(Boolean).map(esc).join(' · ') + '</div>' +
      (sg.length ? '<div>' + sg.map(function (g) { return '<span class="chip inv dchip">' + esc(g.deal) + '</span>'; }).join('') + '</div>' : '') + '</td>' +
      '<td>' + (s.contact ? esc(s.contact) : '<span class="muted">—</span>') + (tel ? '<div>' + tel + '</div>' : '') + (s.email ? '<div class="muted">' + esc(s.email) + '</div>' : '') + '</td>' +
      '<td><span class="chip' + (s.stage === 'co_gia' || s.stage === 'khao_sat' || s.stage === 'chot' ? ' inv' : '') + '">' + esc(SITE_STAGE[s.stage] || s.stage) + '</span>' + (s.lastAt ? '<div class="muted">chạm ' + esc(dmy(s.lastAt.slice(0, 10))) + '</div>' : '') + '</td>' +
      '<td>' + (s.price ? esc(s.price) : '<span class="muted">—</span>') + '</td>' +
      '<td>' + esc(s.nextStep) + (s.due ? ' <span class="' + (isLate ? 'late' : 'muted') + '">· ' + esc(isLate ? (s.due < today ? 'quá hạn ' + (-daysTo(s.due)) + ' ngày' : 'hôm nay') : dmy(s.due)) + '</span>' : '') + '</td></tr>';
    if (siteOpen === s.id) html += '<tr><td colspan="5" class="ed">' + siteForm(s) + '</td></tr>';
    return html;
  });
  if (siteOpen === 0) rows.unshift('<tr><td colspan="5" class="ed">' + siteForm(null) + '</td></tr>');
  $('site-body').innerHTML = rows.length ? rows.join('') : '<tr><td colspan="5" class="muted">Không có điểm nào ở mục này.</td></tr>';
}
function siteForm(s) {
  var defKind = siteKindFilter === 'buildings' ? 'chung_cu' : 'tttm';
  s = s || { name: '', kind: defKind, area: '', parent: '', contact: '', phone: '', email: '', stage: 'chua', price: '', nextStep: '', due: '', note: '', forDeal: '' };
  function inp(k, label, wide, type) {
    return '<label' + (wide ? ' class="wide"' : '') + '>' + label + '<input data-f="' + k + '" type="' + (type || 'text') + '" value="' + esc(s[k] || '') + '"></label>';
  }
  function sel(k, label, opts) {
    return '<label>' + label + '<select data-f="' + k + '">' + Object.keys(opts).map(function (o) {
      return '<option value="' + o + '"' + (s[k] === o ? ' selected' : '') + '>' + esc(opts[o]) + '</option>';
    }).join('') + '</select></label>';
  }
  var h = '<div class="site-form" data-form="' + (s.id || 0) + '">' +
    inp('name', 'Tên điểm / Chung cư / Tòa nhà') + sel('kind', 'Loại', SITE_KIND) + sel('stage', 'Bước', SITE_STAGE) + inp('area', 'Khu / quận') +
    inp('parent', 'Chủ đầu tư / Mall (nếu có)') + inp('forDeal', 'Cho deal (vd DHG, Nestlé)') +
    inp('contact', 'Đầu mối (Tên · BQL/BQT/Leasing)') + inp('phone', 'SĐT') + inp('email', 'Email') +
    inp('price', 'Giá đã nghe', true) + inp('nextStep', 'Việc tiếp theo', true) + inp('due', 'Hạn', false, 'date') +
    '<label class="wide">Ghi chú<textarea data-f="note" rows="2">' + esc(s.note || '') + '</textarea></label></div>';
  if (s.id) {
    h += '<div class="site-log"><select data-log-kind>' + Object.keys(SITE_LOG).map(function (k) { return '<option value="' + k + '">' + SITE_LOG[k] + '</option>'; }).join('') + '</select>' +
      '<input data-log-text placeholder="Kết quả: nói gì, giá bao nhiêu, hẹn gì… (ghi vào Bộ nhớ chung)">' +
      '<button class="solid" data-act="log">Ghi lại</button></div>';
  }
  h += '<div class="site-acts">' + (s.id ? '<button class="line" data-act="del">Xoá điểm</button>' : '') +
    '<button class="line" data-act="close">Đóng</button><button class="solid" data-act="save">Lưu</button></div>';
  return h;
}
function siteFields(box) {
  var o = {};
  box.querySelectorAll('[data-f]').forEach(function (el) { o[el.getAttribute('data-f')] = el.value; });
  return o;
}
$('b-site-add').onclick = function () { siteOpen = siteOpen === 0 ? null : 0; renderSites(); };
$('site-goals').onclick = async function (e) {
  if (e.target.closest('[data-goal-new]')) { goalEdit = 0; renderGoals(); return; }
  var ed = e.target.closest('[data-goal-edit]');
  if (ed) { e.preventDefault(); e.stopPropagation(); goalEdit = Number(ed.getAttribute('data-goal-edit')); renderGoals(); return; }
  var act = e.target.closest('[data-goal-act]');
  if (act) {
    var box = act.closest('[data-goal-form]'), id = Number(box.getAttribute('data-goal-form')), a = act.getAttribute('data-goal-act'), r;
    if (a === 'close') { goalEdit = null; renderGoals(); return; }
    act.disabled = true;
    if (a === 'save') {
      var f = {};
      box.querySelectorAll('[data-g]').forEach(function (el) { f[el.getAttribute('data-g')] = el.value; });
      if (!f.deal.trim()) { act.disabled = false; box.querySelector('[data-g=deal]').focus(); return; }
      r = await api(id ? '/api/site-goals/' + id : '/api/site-goals', 'POST', f);
    } else if (a === 'del') {
      if (!confirm('Xoá mục tiêu này? Các điểm vẫn giữ nguyên.')) { act.disabled = false; return; }
      r = await api('/api/site-goals/' + id, 'DELETE');
      if (siteFilter === 'goal:' + id) siteFilter = '';
    }
    if (r && !r.ok) { act.disabled = false; alert('Không lưu được: ' + (r.error || r._status)); return; }
    goalEdit = null;
    refreshSites();
    return;
  }
  if (e.target.closest('[data-goal-form]')) return;
  var card = e.target.closest('[data-goal]');
  if (!card) return;
  var key = 'goal:' + card.getAttribute('data-goal');
  siteFilter = siteFilter === key ? '' : key; siteOpen = null; renderSites();
};
if ($('site-kinds')) $('site-kinds').onclick = function (e) {
  var b = e.target.closest('[data-sk]');
  if (!b) return;
  siteKindFilter = b.getAttribute('data-sk'); siteOpen = null; renderSites();
};
$('site-stages').onclick = function (e) {
  var b = e.target.closest('[data-sf]');
  if (!b) return;
  siteFilter = b.getAttribute('data-sf'); siteOpen = null; renderSites();
};
$('site-body').onclick = async function (e) {
  var act = e.target.closest('[data-act]');
  if (act) {
    var td = act.closest('td.ed'), form = td.querySelector('[data-form]'), id = Number(form.getAttribute('data-form'));
    var a = act.getAttribute('data-act'), r;
    if (a === 'close') { siteOpen = null; renderSites(); return; }
    act.disabled = true;
    if (a === 'save') {
      var f = siteFields(form);
      if (!f.name.trim()) { act.disabled = false; form.querySelector('[data-f=name]').focus(); return; }
      r = await api(id ? '/api/sites/' + id : '/api/sites', 'POST', f);
      if (r.ok) siteOpen = null;
    } else if (a === 'log') {
      var text = td.querySelector('[data-log-text]').value.trim();
      if (!text) { act.disabled = false; td.querySelector('[data-log-text]').focus(); return; }
      var body = siteFields(form);
      body.kind = td.querySelector('[data-log-kind]').value; body.text = text;
      r = await api('/api/sites/' + id + '/log', 'POST', body);
      if (r.ok) siteOpen = null;
    } else if (a === 'del') {
      if (!confirm('Xoá điểm này khỏi bảng Tìm mặt bằng?')) { act.disabled = false; return; }
      r = await api('/api/sites/' + id, 'DELETE');
      if (r.ok) siteOpen = null;
    }
    if (r && !r.ok) { act.disabled = false; alert('Không lưu được: ' + (r.error || r._status)); return; }
    refreshSites();
    return;
  }
  if (e.target.closest('td.ed')) return;
  var tr = e.target.closest('tr[data-site]');
  if (!tr) return;
  var sid = Number(tr.getAttribute('data-site'));
  siteOpen = siteOpen === sid ? null : sid;
  renderSites();
};
try { if (localStorage.getItem('projRestOpen') === '1') $('proj-rest').open = true; } catch (e) {}
$('proj-rest').addEventListener('toggle', function () {
  try { localStorage.setItem('projRestOpen', $('proj-rest').open ? '1' : '0'); } catch (e) {}
});
function cardDeals(gid) {
  var ls = (projData.links || []).filter(function (l) { return l.groupId === gid; });
  return ls.length ? '<div class="deals">' + ls.map(function (l) {
    var d = l.deal;
    return esc(d.title) + ': <b style="color:var(--ink)">' + money(d.value, d.currency) + '</b> · ' + esc(STAGE[d.stage] || d.stage) + (d.warnings.length ? ' · ⚠ ' + esc(d.warnings[0]) : '');
  }).join('<br>') + '</div>' : '';
}
function renderProjects() {
  var ps = projData.projects;
  var open = 0, late = 0, stuck = 0;
  ps.forEach(function (p) { open += p.openCount; late += p.overdueCount; if (p.health === 'vuong' || p.health === 'cham') stuck++; });
  $('proj-rest-sum').textContent = ps.length + ' dự án · ' + open + ' việc mở' + (late ? ' · ' + late + ' trễ' : '');
  $('pk-proj').textContent = ps.length; $('pk-open').textContent = open; $('pk-late').textContent = late; $('pk-stuck').textContent = stuck;
  $('b-projects').title = ps.length ? ps.length + ' dự án · ' + open + ' việc mở' + (late ? ' · ' + late + ' trễ' : '') : 'Dự án · việc theo người';
  fillSelect($('pf-owner'), 'Tất cả người', [['-', 'Chưa ai nhận']].concat(projData.owners.map(function (o) {
    return [o.name, o.name + ' (' + o.open + (o.overdue ? ', ' + o.overdue + ' trễ' : '') + ')'];
  })));
  fillSelect($('pf-proj'), 'Tất cả dự án', ps.map(function (p) { return [p.groupId, p.name || 'Nhóm']; }));

  $('proj-cards').innerHTML = ps.length ? ps.map(function (p) {
    return '<div class="pcard"><div class="top"><span class="nm">' + esc(p.name || 'Nhóm') + '</span>' +
      '<span class="health ' + p.health + '">' + esc(HEALTH[p.health] || p.health) + '</span></div>' +
      '<div class="sum">' + esc(p.summary || 'AI chưa đọc nhóm này.') + '</div>' + cardDeals(p.groupId) +
      '<div class="ft"><span>' + p.openCount + ' việc mở' + (p.overdueCount ? ' · <b style="color:var(--ink)">' + p.overdueCount + ' trễ</b>' : '') + '</span>' +
      (p.accountId ? '<button class="line" data-open="' + p.accountId + '" data-gid="' + esc(p.groupId) + '">Mở nhóm</button>' : '') + '</div></div>';
  }).join('') : '<p class="muted">Chưa theo dõi dự án nào. Mở một nhóm Zalo ở cột trái, rồi bấm "Theo dõi nhóm này như một dự án" ở cột phải.' +
    (projData.aiEnabled ? '' : ' (Cần đặt ANTHROPIC_API_KEY trước.)') + '</p>';

  var tasks = projData.items.filter(function (i) { return i.kind === 'task'; });
  $('proj-owners').innerHTML = tasks.length ? byOwner(tasks).map(function (g) {
    var lateN = g.items.filter(isLate).length;
    return '<div class="owner-box"><div class="grp"><span>' + esc(g.owner || 'Chưa ai nhận') + '</span><span class="muted">' +
      g.items.length + ' việc' + (lateN ? ' · ' + lateN + ' trễ' : '') + '</span></div>' +
      g.items.map(function (i) { return itemHtml(i, true); }).join('') + '</div>';
  }).join('') : '<p class="muted">Không có việc nào khớp.</p>';
}
function digestInfoText(r) {
  var base = 'Việc trễ, việc tới hạn, dự án đang vướng, ghép từ sổ việc. Không gọi AI. ';
  if (!r.account) return base + 'Chưa tự gửi: đặt DIGEST_ACCOUNT_ID (tài khoản gửi) trong .env.';
  return base + 'Tự gửi lúc ' + r.hour + 'h' + (r.sunday ? '' : ' (trừ Chủ nhật)') + ' qua Zalo của ' + r.account.label +
    ' tới ' + r.to + (r.account.connected ? '' : ' (tài khoản đang mất kết nối)') +
    (r.lastSentDay ? '. Lần gửi gần nhất: ' + r.lastSentDay.split('-').reverse().join('/') : '') + '.';
}
$('b-digest-view').onclick = async function () {
  var pre = $('digest-text');
  if (!pre.hidden) { pre.hidden = true; $('b-digest-view').textContent = 'Xem bản tin'; return; }
  var r = await api('/api/digest');
  if (!r.ok) { $('digest-info').textContent = 'Lỗi: ' + (r.error || r._status); return; }
  pre.textContent = r.text; pre.hidden = false;
  $('b-digest-view').textContent = 'Ẩn bản tin';
  $('digest-info').textContent = digestInfoText(r);
};
$('b-digest-send').onclick = async function () {
  var btn = $('b-digest-send');
  btn.disabled = true;
  var r = await api('/api/digest/send', 'POST');
  btn.disabled = false;
  $('digest-info').textContent = r.ok ? 'Đã gửi ' + r.parts + ' tin tới ' + r.to + ' lúc ' + new Date().toLocaleTimeString('vi-VN') + '.' : 'Chưa gửi được: ' + (r.error || r._status);
};
// ── Màn hình chính: Trung tâm AI Agents (Stitch Elevated UI) + Việc cần chú ý ──
var homeKey = '';
var D_ICO = {
  bldg: '<svg viewBox="0 0 24 24"><path d="M4 21h16M6 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M16 11h2a2 2 0 0 1 2 2v8M9 7h2M9 11h2M9 15h2M13 7h1M13 11h1M13 15h1"/></svg>',
  compass: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>',
  brief: '<svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/></svg>',
  radar: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><path d="M12 12l5.5-5.5"/></svg>',
  chat: '<svg viewBox="0 0 24 24"><path d="M21 12a8.5 8.5 0 0 1-12.4 7.5L3 21l1.5-5.6A8.5 8.5 0 1 1 21 12z"/><path d="M8 10h8M8 14h5"/></svg>',
  mic: '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8"/></svg>',
  cal: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
  wave: '<svg viewBox="0 0 24 24"><path d="M4 12v0M8 8v8M12 5v14M16 8v8M20 12v0"/></svg>',
  bell: '<svg viewBox="0 0 24 24"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0"/></svg>',
  mail: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>',
};
function dashVnd(n) { return Math.round(Number(n) || 0).toLocaleString('vi-VN') + 'đ'; }
function dashCard(opts) {
  var cardCls = 'ag-card' + (opts.feat ? ' is-feat' : '') + (opts.run ? ' is-run' : '') + (opts.err ? ' is-err' : '');
  var kindCls = 'ag-kind' + (opts.kindCls ? ' ' + opts.kindCls : '');
  var metrics = (opts.metrics || []).map(function (m) {
    var vcls = 'v' + (m.tone ? ' ' + m.tone : '');
    return '<div class="ag-m"><div class="' + vcls + '">' + esc(String(m.v)) + '</div><div class="l">' + esc(m.l) + '</div></div>';
  }).join('');
  var stripCls = 'ag-strip' + (opts.stripCls ? ' ' + opts.stripCls : '');
  var stripIco = opts.run ? '<span class="dpulse"></span>' : (D_ICO[opts.stripIco] || D_ICO.clock);
  return '<article class="' + cardCls + '">' +
    '<div>' +
      '<div class="ag-top">' +
        '<div class="ag-id">' +
          '<div class="ag-ico ' + esc(opts.icoCls || 'indigo') + '">' + (D_ICO[opts.ico] || D_ICO.bldg) + '</div>' +
          '<div><h3 class="ag-title">' + esc(opts.name) + '</h3><p class="ag-sub">' + esc(opts.sub) + '</p></div>' +
        '</div>' +
        '<span class="' + kindCls + '">' + (opts.run && opts.kindCls === 'browser' ? '<span class="kdot"></span>' : '') + esc(opts.kind) + '</span>' +
      '</div>' +
      '<div class="ag-metrics">' + metrics + '</div>' +
      '<div class="' + stripCls + '">' + stripIco + '<span class="stxt">' + opts.line + '</span></div>' +
    '</div>' +
    '<div class="ag-acts">' + opts.acts + '</div>' +
  '</article>';
}
function renderDashGoogle() {
  var g = gState;
  var head = '<div class="att-top"><h3>Lịch &amp; Mail hôm nay</h3><span class="att-badge mut">Google Workspace</span></div>';
  if (!g || !g.connected) {
    return '<div class="dash-att-card"><div>' + head +
      '<p class="muted" style="margin:6px 0 0;line-height:1.5">Chưa kết nối Google Calendar &amp; Gmail. Nối tài khoản để hiện lịch hẹn khảo sát, demo và thư chưa đọc ngay tại đây.</p>' +
      '</div><a class="mail-bar" href="#mail" data-gomail><span class="mail-bar-l">' + D_ICO.mail + '<span>Thiết lập Google Workspace</span></span><span class="mail-bar-r">Mở cài đặt →</span></a></div>';
  }
  var today = new Date().toLocaleDateString('en-CA', TZVN), now = Date.now();
  var evs = (g.events || []).filter(function (e) { return evDay(e) === today && (e.allDay || Date.parse(e.end) > now); }).slice(0, 4);
  var evRows = evs.length ? '<div class="cal-list">' + evs.map(function (e, idx) {
    var tm = e.allDay ? 'Cả ngày' : hhmm(new Date(e.start));
    var sub = [e.location, e.meet ? 'Google Meet' : ''].filter(Boolean).join(' · ') || 'Google Calendar';
    return '<div class="cal-row" data-gocal><div class="cal-row-l"><span class="cal-tm' + (idx === 0 ? ' next' : '') + '">' + esc(tm) + '</span>' +
      '<div style="min-width:0"><div class="cal-t">' + esc(e.title) + '</div><div class="cal-s">' + esc(sub) + '</div></div></div>' +
      '<span class="muted">›</span></div>';
  }).join('') + '</div>' : '<p class="muted" style="margin:6px 0 0">Không còn lịch hẹn nào trong hôm nay.</p>';
  var accts = g.accounts || [];
  var unread = accts.length ? accts.reduce(function (n, a) { return n + (a.unread || 0); }, 0) : (g.unread || 0);
  return '<div class="dash-att-card"><div>' + head + evRows + '</div>' +
    '<a class="mail-bar" href="#mail" data-gomail><span class="mail-bar-l">' + D_ICO.mail +
    '<span>' + (unread ? unread + ' thư chưa đọc' : 'Hộp thư đã đọc hết') + '</span></span>' +
    '<span class="mail-bar-r">Mở hộp thư →</span></a></div>';
}
function renderAgentsDashboard(data, r, alerts) {
  var a = data.agents || {}, m = data.meta || {};
  var b = a.buildings || {}, fb = a.facebook, li = a.linkedin, h = a.hunt || {}, ch = a.chat || {}, cp = a.callsProjects || {};
  var runningNames = [];
  if (fb && fb.running) runningNames.push('Facebook');
  if (li && li.running) runningNames.push('LinkedIn');
  if (h.scanning) runningNames.push('Săn tín hiệu Web');
  if (cp.callsProcessing > 0) runningNames.push('Cuộc gọi');
  if (cp.reportRunning) runningNames.push('Báo cáo');
  var pendingTotal = (fb ? fb.drafts : 0) + (li ? li.drafts : 0) + (cp.callsPendingActions || 0) + (ch.needsHuman || 0) + (b.dueToday || 0);
  var pct = m.budgetVnd > 0 ? Math.min(100, Math.round(((m.todayVnd || 0) / m.budgetVnd) * 100)) : 0;

  var pills = '';
  if (runningNames.length) {
    pills += '<span class="dpill run"><span class="dpulse"></span>' + runningNames.length + ' Agent đang chạy: ' + esc(runningNames.join(', ')) + '</span>';
  } else {
    pills += '<span class="dpill ready"><span class="ddot"></span>6 Agents sẵn sàng · ' + esc(m.backend === 'claude-code' ? 'Claude máy' : (m.aiEnabled ? 'API' : 'Chưa bật AI')) + '</span>';
  }
  if (pendingTotal > 0) {
    pills += '<span class="dpill d-warn"><span class="ddot err"></span>' + pendingTotal + ' mục cần duyệt</span>';
  }
  pills += '<span class="dpill clk" data-dash="overview" title="Xem bảng tài khoản &amp; chi phí AI">Hôm nay: <b>' + esc(dashVnd(m.todayVnd)) + '</b>' +
    (m.budgetVnd ? ' <span style="color:#464555">/ ' + esc(dashVnd(m.budgetVnd)) + '</span><span class="dpill-bar"><i style="width:' + pct + '%"></i></span>' : '') + '</span>';
  pills += '<button class="dpill-ref" data-dash="refresh" title="Làm mới dữ liệu">' + D_ICO.refresh + '</button>';

  var cards = [];

  // 1. Agent Tìm Chung cư · Tòa nhà
  var bLine = '';
  if (b.nextDue && b.nextDue.length) {
    var topSite = b.nextDue[0];
    bLine = '<span class="hi">Tiếp theo:</span> ' + esc(topSite.name) + ' (' + esc(SITE_KIND[topSite.kind] || topSite.kind) + ')' +
      (topSite.nextStep ? ' — ' + esc(topSite.nextStep) : '') +
      (topSite.due ? ' · <span class="due">Hạn ' + esc(dmy(topSite.due)) + '</span>' : '');
  } else if (!b.buildingsTotal) {
    bLine = '<span class="hi">Sẵn sàng:</span> Bấm <b>+ Thêm chung cư</b> để bắt đầu danh sách BQL / BQT chung cư &amp; tòa nhà.';
  } else {
    bLine = '<span class="hi">Phễu:</span> ' + (b.chungCu || 0) + ' chung cư · ' + (b.toaNha || 0) + ' tòa VP · ' + (b.otherSites || 0) + ' TTTM/khác · ' + (b.goals || 0) + ' mục tiêu deal.';
  }
  cards.push(dashCard({
    feat: true,
    ico: 'bldg', icoCls: 'indigo',
    name: 'Agent Tìm Chung cư · Tòa nhà',
    sub: 'Mặt bằng đặt máy · BQL/BQT chung cư, tòa nhà VP & TTTM',
    kind: 'Phễu mặt bằng', kindCls: 'indigo',
    metrics: [
      { v: b.buildingsTotal || 0, l: (b.chungCu || 0) + ' chung cư · ' + (b.toaNha || 0) + ' tòa VP' },
      { v: b.dueToday || 0, l: 'Tới hạn hôm nay', tone: (b.dueToday || 0) > 0 ? 'd-err' : '' },
      { v: (b.chot || 0) + ' / ' + (b.warm || 0), l: 'Đã chốt / Đang nói' },
    ],
    stripCls: 'indigo', stripIco: 'cal', line: bLine,
    acts: '<button class="ag-btn dark" data-dash="sites-bldg">Mở Chung cư · Tòa nhà</button>' +
      '<button class="ag-btn out" data-dash="sites-new-bldg">+ Thêm chung cư</button>' +
      '<button class="ag-btn ghost right" data-dash="sites-all">Tất cả (' + (b.total || 0) + ')</button>',
  }));

  // 2. Agent Săn khách Facebook
  var fbRun = fb && fb.running;
  var fbLine = !fb ? 'Chưa tải được trạng thái Facebook.' : fbRun
    ? '<b>Đang chạy (bước ' + fbRun.steps + '):</b> ' + esc(fbRun.step)
    : (fb.auto ? 'Tự chạy ' + fb.hour + 'h' : 'Đang tắt tự chạy') + ' · ' + fb.groups + ' nhóm · ' + fb.lessons + ' điều AI đã học' +
      (fb.lastRun ? ' · lần cuối ' + esc(ago(fb.lastRun.startedAt)) + ' <span class="' + (fb.lastRun.status === 'ok' ? 'ok' : 'bad') + '">(' + esc(fb.lastRun.status) + ')</span>' : '');
  cards.push(dashCard({
    run: !!fbRun, err: !!(fb && fb.lastRun && fb.lastRun.status === 'error'),
    ico: 'compass', icoCls: 'sky',
    name: 'Agent Săn khách Facebook',
    sub: 'Tự duyệt Chrome · đọc group, gom agency bình luận, bình luận dạo',
    kind: 'Browser Agent', kindCls: 'browser',
    metrics: [
      { v: fb ? fb.oppsNew : 0, l: 'Cơ hội mới' },
      { v: fb ? fb.leadsNew : 0, l: 'Agency bình luận' },
      { v: fb ? fb.drafts : 0, l: 'Nháp chờ duyệt', tone: fb && fb.drafts > 0 ? 'd-warn' : '' },
    ],
    stripCls: fbRun ? 'live' : '', stripIco: 'clock', line: fbLine,
    acts: '<button class="ag-btn pri" data-dash="fb">Mở Facebook</button>' +
      (fbRun
        ? '<button class="ag-btn stop" data-dash="fb-stop">⏸ Dừng</button>'
        : '<button class="ag-btn out" data-dash="fb-run"' + (fb && fb.busyOther ? ' disabled title="LinkedIn đang dùng Chrome"' : '') + '>▶ Chạy ngay</button>'),
  }));

  // 3. Agent Săn khách LinkedIn
  var liRun = li && li.running;
  var liLine = !li ? 'Chưa tải được trạng thái LinkedIn.' : liRun
    ? '<b>Đang chạy (bước ' + liRun.steps + '):</b> ' + esc(liRun.step)
    : (li.auto ? 'Tự chạy ' + li.hour + 'h' : 'Đang tắt tự chạy') + ' · ' + li.lessons + ' điều AI đã học · nhắn hôm nay ' + li.msgsToday +
      (li.lastRun ? ' · lần cuối ' + esc(ago(li.lastRun.startedAt)) + ' <span class="' + (li.lastRun.status === 'ok' ? 'ok' : 'bad') + '">(' + esc(li.lastRun.status) + ')</span>' : '');
  cards.push(dashCard({
    run: !!liRun, err: !!(li && li.lastRun && li.lastRun.status === 'error'),
    ico: 'brief', icoCls: 'blue',
    name: 'Agent Săn khách LinkedIn',
    sub: 'Tự duyệt Chrome · tìm BD/Brand/Agency, gửi lời mời & tin làm quen',
    kind: 'Browser Agent', kindCls: 'browser',
    metrics: [
      { v: li ? li.drafts : 0, l: 'Nháp chờ duyệt', tone: li && li.drafts > 0 ? 'd-warn' : '' },
      { v: li ? li.approved : 0, l: 'Đã duyệt chờ gửi' },
      { v: li ? (li.doneToday + '/' + li.capToday) : '0/20', l: 'Lời mời hôm nay' },
    ],
    stripCls: liRun ? 'live' : '', stripIco: 'clock', line: liLine,
    acts: '<button class="ag-btn pri" data-dash="li">Mở LinkedIn</button>' +
      (liRun
        ? '<button class="ag-btn stop" data-dash="li-stop">⏸ Dừng</button>'
        : '<button class="ag-btn out" data-dash="li-run"' + (li && li.busyOther ? ' disabled title="Facebook đang dùng Chrome"' : '') + '>▶ Chạy ngay</button>'),
  }));

  // 4. Agent Săn tín hiệu Web
  var hLine = h.scanning
    ? '<b>Đang quét:</b> ' + esc(h.scanning) + '…'
    : 'Tự quét ' + (h.scanHour || 7) + 'h sáng · ' + (h.openPosts || 0) + ' bài FB mở' +
      (h.lastScanAt ? ' · lần cuối ' + esc(ago(h.lastScanAt)) : ' · chưa quét lần nào') +
      (h.sourcesErr ? ' · <b>' + h.sourcesErr + ' nguồn lỗi</b>' : '');
  cards.push(dashCard({
    run: !!h.scanning, err: (h.sourcesErr || 0) > 0,
    ico: 'radar', icoCls: 'rose',
    name: 'Agent Săn tín hiệu Web',
    sub: 'Quét trang tuyển dụng & chấm điểm brand đang cần sampling/event',
    kind: 'AI Workflow',
    metrics: [
      { v: h.hot || 0, l: 'Công ty nóng', tone: (h.hot || 0) > 0 ? 'd-err' : '' },
      { v: h.openLeads || 0, l: 'Lead đang mở' },
      { v: (h.sourcesOk || 0) + '/' + (h.sourcesTotal || 0), l: 'Nguồn chạy tốt' },
    ],
    stripCls: h.scanning ? 'live' : '', stripIco: 'globe', line: hLine,
    acts: '<button class="ag-btn pri" data-dash="hunt">Mở Săn khách</button>' +
      '<button class="ag-btn out" data-dash="hunt-run"' + (h.scanning ? ' disabled' : '') + '>' + (h.scanning ? 'Đang quét…' : '▶ Quét ngay') + '</button>',
  }));

  // 5. Agent Chat Zalo & WhatsApp
  var arLabel = ch.autoReplyMode === 'all' ? 'Tất cả 1-1' : ch.autoReplyMode === 'selected' ? 'Chọn lọc (' + (ch.autoReplyThreads || 0) + ' khách)' : 'Đang tắt (gợi ý tay)';
  var chLine = 'Tự trả lời: ' + esc(arLabel) + ' · Ghi chú AI: ' + (ch.notesEnabled ? 'Bật' : 'Tắt') + ' · Hôm nay ' + (ch.inToday || 0) + ' tin' +
    (ch.waKind === 'connected' ? ' · WhatsApp: ' + (ch.waUnread || 0) + ' chưa đọc' : '');
  cards.push(dashCard({
    err: ch.zaloTotal > 0 && ch.zaloConnected === 0,
    ico: 'chat', icoCls: 'mint',
    name: 'Agent Chat Zalo & WhatsApp',
    sub: 'Ghi chú khách · đẩy bước phễu · gợi ý & tự trả lời theo ai-context.md',
    kind: 'AI Workflow',
    metrics: [
      { v: ch.waiting || 0, l: 'Khách đang chờ', tone: (ch.waiting || 0) > 0 ? 'd-warn' : '' },
      { v: ch.needsHuman || 0, l: 'AI báo cần người', tone: (ch.needsHuman || 0) > 0 ? 'd-err' : '' },
      { v: (ch.zaloConnected || 0) + '/' + (ch.zaloTotal || 0), l: 'Zalo kết nối' },
    ],
    stripIco: 'chat', line: chLine,
    acts: '<button class="ag-btn pri" data-dash="chat-wait">Lọc đang chờ</button>' +
      '<button class="ag-btn out" data-dash="wa">WhatsApp' + (ch.waUnread ? ' (' + ch.waUnread + ')' : '') + '</button>' +
      '<button class="ag-btn ghost right" data-dash="overview">Tài khoản &amp; AI</button>',
  }));

  // 6. Agent Cuộc gọi & Dự án
  var cpRun = (cp.callsProcessing || 0) > 0 || cp.reportRunning;
  var cpLine = cp.callsProcessing > 0
    ? '<b>Đang xử lý:</b> Gỡ băng &amp; phân tích ' + cp.callsProcessing + ' cuộc gọi bằng Whisper + AI…'
    : cp.reportRunning
      ? '<b>Đang tổng hợp:</b> Báo cáo công việc các nhóm Zalo…'
      : 'Whisper local: ' + (cp.whisperReady ? 'Sẵn sàng' : 'Chưa cài') + ' · ' + (cp.callsTotal || 0) + ' cuộc gọi · Báo cáo tự động ' +
        ((cp.reportHours && cp.reportHours.length) ? cp.reportHours.map(function (hr) { return hr + 'h'; }).join(', ') : 'tắt');
  cards.push(dashCard({
    run: cpRun,
    ico: 'mic', icoCls: 'violet',
    name: 'Agent Cuộc gọi & Dự án',
    sub: 'Ghi âm Whisper local · tách lệnh 1 chạm · sổ việc nhóm Zalo & báo cáo',
    kind: 'Pipeline AI', kindCls: 'violet',
    metrics: [
      { v: cp.callsPendingActions || 0, l: 'Lệnh gọi chờ duyệt', tone: (cp.callsPendingActions || 0) > 0 ? 'd-warn' : '' },
      { v: cp.khanAlerts || 0, l: 'Việc dự án khẩn', tone: (cp.khanAlerts || 0) > 0 ? 'd-err' : '' },
      { v: (cp.projects || 0) + ' · ' + (cp.openTasks || 0), l: 'Dự án · Việc mở' },
    ],
    stripCls: cpRun ? 'live' : '', stripIco: 'wave', line: cpLine,
    acts: '<button class="ag-btn pri" data-dash="calls">Mở Cuộc gọi</button>' +
      '<button class="ag-btn out" data-dash="projects">Mở Dự án</button>' +
      '<button class="ag-btn ghost right" data-dash="report-run"' + (cp.reportRunning ? ' disabled' : '') + '>' + (cp.reportRunning ? 'Đang báo cáo…' : 'Tạo báo cáo') + '</button>',
  }));

  // Bottom Right Card: Cảnh báo dự án & Báo cáo AI
  var repBox = (r.report && r.report.overview)
    ? '<div class="ai-ovw"><b>Báo cáo ' + esc(fmtWhen(r.report.createdAt)) + ':</b> ' + esc(r.report.overview) + '</div>'
    : '';
  var alertBody = alerts.length
    ? alertGroupsHtml(alerts, $('msgs'))
    : '<p class="muted" style="margin:4px 0 0">' + (r.projects ? 'Không có việc trễ, vướng hay sắp tới hạn.' : 'Chưa theo dõi dự án nào. Mở một nhóm công việc → cột phải → bật theo dõi.') + '</p>';
  var rightAtt = '<div class="dash-att-card"><div><div class="att-top"><h3>Cảnh báo dự án &amp; Báo cáo AI</h3><span class="att-badge">AI Tóm tắt</span></div>' +
    repBox + '<div class="att-alerts">' + alertBody + '</div></div></div>';

  return '<div class="dash">' +
    '<header class="dash-bar"><div class="dash-bar-in">' +
      '<div><div class="dash-eye"><b>TRUNG TÂM ĐIỀU HÀNH AI</b><span>·</span><span>Trợ lý khách · TryOh!</span></div>' +
        '<h1 class="dash-h1">Đội ngũ AI Agents</h1>' +
        '<p class="dash-sub">6 trợ lý đang vận hành theo từng mảng việc · cập nhật <b>' + hhmm(new Date()) + '</b></p></div>' +
      '<div class="dash-pills">' + pills + '</div>' +
    '</div></header>' +
    '<div class="dash-body">' +
      '<div class="ag-grid">' + cards.join('') + '</div>' +
      '<section class="att-sec">' +
        '<div class="att-head"><div class="att-head-l">' + D_ICO.bell + '<h2>Việc cần chú ý hôm nay</h2></div>' +
          '<span>' + r.projects + ' dự án · ' + r.open + ' việc mở · cập nhật tự động từ Calendar, Gmail &amp; Dự án</span></div>' +
        '<div class="att-grid">' + renderDashGoogle() + rightAtt + '</div>' +
      '</section>' +
    '</div>' +
  '</div>';
}
async function refreshHome() {
  var data, r;
  try {
    data = await api('/api/agents/summary');
  } catch (e) { return; }
  if (!data || !data.ok) return;
  r = data.alerts || { projects: 0, open: 0, alerts: [], report: null };
  var alerts = r.alerts || [];
  var khan = alerts.filter(function (a) { return a.level === 'khan'; }).length;
  $('proj-khan').hidden = !khan;
  $('proj-khan').textContent = khan;
  $('proj-khan').title = khan + ' việc khẩn';
  if (view !== 'chat' || current) { homeKey = ''; return; }
  $('app').classList.add('ov-mode');
  $('msgs').classList.add('dash-mode');
  var html = renderAgentsDashboard(data, r, alerts);
  if (html === homeKey) return;
  homeKey = html;
  $('msgs').innerHTML = html;
}
$('msgs').addEventListener('click', async function (e) {
  var btn = e.target.closest && e.target.closest('[data-dash]');
  if (!btn) return;
  var act = btn.getAttribute('data-dash');
  if (act === 'refresh') { homeKey = ''; refreshHome(); return; }
  if (act === 'sites-bldg') { openSitesView('buildings', false); return; }
  if (act === 'sites-new-bldg') { openSitesView('buildings', true); return; }
  if (act === 'sites-all') { openSitesView('', false); return; }
  if (act === 'fb') { showSocial('fb'); return; }
  if (act === 'li') { showSocial('li'); return; }
  if (act === 'hunt') { showHunt(); return; }
  if (act === 'wa') { showWhatsapp(false); return; }
  if (act === 'overview') { showOverview(); return; }
  if (act === 'calls') { showCalls(); return; }
  if (act === 'projects') {
    showProjects();
    if ($('proj-rest')) { $('proj-rest').open = true; $('proj-rest').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    return;
  }
  if (act === 'chat-wait') { setWaiting(true); refreshThreads(); return; }
  if (act === 'fb-run' || act === 'li-run') {
    var ch = act.slice(0, 2);
    btn.disabled = true;
    var r = await api('/api/social/' + ch + '/run', 'POST', {});
    if (!r.ok) alert('Không chạy được: ' + (r.error || r._status));
    homeKey = ''; refreshHome();
    return;
  }
  if (act === 'fb-stop' || act === 'li-stop') {
    var ch2 = act.slice(0, 2);
    btn.disabled = true;
    await api('/api/social/' + ch2 + '/pause', 'POST', { on: true });
    homeKey = ''; refreshHome();
    return;
  }
  if (act === 'hunt-run') {
    btn.disabled = true;
    var hs = await api('/api/hunt/scan', 'POST', { jobs: true, fb: false });
    if (!hs.ok) alert('Không quét được: ' + (hs.error || hs._status));
    homeKey = ''; refreshHome();
    return;
  }
  if (act === 'report-run') {
    btn.disabled = true;
    await api('/api/report/run', 'POST');
    homeKey = ''; refreshHome();
    return;
  }
});
function goHome() {
  current = null; currentData = null; homeKey = '';
  $('app').classList.remove('in-chat');
  $('chat-head').hidden = true; $('composer').hidden = true; $('readonly').hidden = true;
  closeSide();
  showChat();
  renderThreads();
  refreshHome();
}
$('brand-home').onclick = goHome;

// ── Báo cáo công việc (9h, 17h) ──
var repId = 0;          // 0 = báo cáo mới nhất
var repWasRunning = false;
var repTimer = null;
var LEVEL = { khan: 'KHẨN', chu_y: 'CHÚ Ý', tin: 'TIN' };
var LV_RANK = { khan: 0, chu_y: 1, tin: 2 };
// Cảnh báo gom theo dự án: dự án có việc khẩn mở sẵn, còn lại gập; mỗi dòng tối đa 2 dòng chữ, bấm để xem hết.
// root = khung đang hiển thị, để giữ dự án nào anh đã mở/gập khi vẽ lại.
function alertGroupsHtml(alerts, root) {
  var was = {};
  if (root) root.querySelectorAll('details.ag').forEach(function (d) { was[d.dataset.p] = d.open; });
  var groups = {}, order = [];
  alerts.forEach(function (a) {
    var k = a.project || 'Khác';
    if (!groups[k]) { groups[k] = []; order.push(k); }
    groups[k].push(a);
  });
  function top(k) { return Math.min.apply(null, groups[k].map(function (a) { return LV_RANK[a.level]; })); }
  order.sort(function (x, y) { return top(x) - top(y) || groups[y].length - groups[x].length; });
  return order.map(function (k) {
    var list = groups[k].slice().sort(function (x, y) { return LV_RANK[x.level] - LV_RANK[y.level]; });
    var c = { khan: 0, chu_y: 0, tin: 0 };
    list.forEach(function (a) { c[a.level]++; });
    var open = k in was ? was[k] : c.khan > 0;
    var cnt = ['khan', 'chu_y', 'tin'].filter(function (l) { return c[l]; }).map(function (l) {
      return '<span class="cnt ' + l + '">' + c[l] + ' ' + LEVEL[l].toLowerCase() + '</span>';
    }).join('');
    return '<details class="ag" data-p="' + esc(k) + '"' + (open ? ' open' : '') + '><summary><b>' + esc(k) + '</b>' + cnt + '</summary><ul>' +
      list.map(function (a) {
        return '<li class="' + a.level + '" title="Bấm để xem hết"><span class="at">' + esc(a.text) +
          (a.source === 'ai' ? ' <span class="asrc">AI</span>' : '') + '</span></li>';
      }).join('') + '</ul></details>';
  }).join('');
}
function aiErrorVi(err) {
  err = String(err || '').replace(/[: ]+$/, '');
  if (/143|timeout|quá thời gian/i.test(err)) return 'AI chạy quá lâu nên bị dừng';
  return 'AI không chạy được' + (err ? ' (' + err + ')' : '');
}
document.addEventListener('click', function (e) {
  var li = e.target.closest && e.target.closest('.ag li');
  if (li) li.classList.toggle('full');
});
var HEALTH_VI = { on: 'đúng tiến độ', cham: 'có việc trễ', vuong: 'đang vướng', chua_ro: 'chưa rõ' };
function fmtWhen(iso) {
  var d = new Date(iso);
  return d.toLocaleDateString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit' }) + ' ' + hhmm(d);
}
async function refreshReport() {
  var r;
  try { r = await api('/api/report' + (repId ? '?id=' + repId : '')); } catch (e) { return; }
  if (!r.ok) return;
  var sched = r.schedule.hours.length ? 'Tự chạy lúc ' + r.schedule.hours.map(function (h) { return h + 'h'; }).join(' và ') + (r.schedule.sunday ? '' : ' (trừ Chủ nhật)') : 'Lịch tự chạy đang tắt (REPORT_HOURS)';
  $('b-rep-run').disabled = r.running;
  $('b-rep-run').textContent = r.running ? 'Đang tạo…' : 'Tạo báo cáo ngay';
  if (repWasRunning && !r.running) repId = 0;
  repWasRunning = r.running;
  clearTimeout(repTimer);
  if (r.running) repTimer = setTimeout(refreshReport, 5000);
  $('rep-pick').innerHTML = (r.list || []).map(function (x) {
    return '<option value="' + x.id + '">' + esc(fmtWhen(x.createdAt)) + (x.khan ? ' · ' + x.khan + ' khẩn' : '') + '</option>';
  }).join('');
  $('rep-pick').hidden = !(r.list && r.list.length > 1);
  var rep = r.report;
  if (!rep) {
    $('rep-info').textContent = (r.running ? 'Đang tạo báo cáo đầu tiên (đọc nhóm + AI, có thể vài phút)… ' : 'Chưa có báo cáo. ') + sched + '.';
    $('rep-body').innerHTML = '';
    return;
  }
  $('rep-pick').value = String(rep.id);
  $('rep-info').textContent = 'Lúc ' + fmtWhen(rep.createdAt) + ' · tính từ ' + fmtWhen(rep.since) + ' · ' + sched + '.';
  var html = '<div class="ovw">' + esc(rep.overview) + '</div>' +
    (rep.ai && !rep.ai.ok ? '<div class="ag-warn">' + esc(aiErrorVi(rep.ai.error)) + ' — báo cáo này chỉ có cảnh báo từ sổ việc.</div>' : '');
  var alerts = rep.alerts || [];
  if (alerts.length) {
    var counts = { khan: 0, chu_y: 0, tin: 0 };
    alerts.forEach(function (a) { counts[a.level]++; });
    html += '<h4>Cảnh báo · ' + counts.khan + ' khẩn · ' + counts.chu_y + ' chú ý' + (counts.tin ? ' · ' + counts.tin + ' tin' : '') + '</h4>' + alertGroupsHtml(alerts, $('rep-body'));
  } else {
    html += '<h4>Không có cảnh báo.</h4>';
  }
  var ps = rep.projects || [];
  if (ps.length) {
    html += '<h4>Tiến độ từng dự án</h4>' + ps.map(function (p) {
      return '<div class="pp"><b>' + esc(p.name || 'Nhóm') + '</b> <span class="muted">· ' + esc(HEALTH_VI[p.health] || p.health) + ' · ' + p.open + ' việc mở' +
        (p.overdue ? ' · ' + p.overdue + ' trễ' : '') + (p.doneSince ? ' · xong ' + p.doneSince : '') + '</span><div>' + esc(p.progress || p.summary || '') + '</div></div>';
    }).join('');
  }
  var qg = rep.quietGroups || [];
  if (qg.length) {
    html += '<h4>Nhóm chưa theo dõi nhưng đang nhiều tin</h4><ul>' + qg.map(function (g) {
      return '<li class="tin">' + esc(g.name || 'Nhóm') + ' · ' + g.messages + ' tin. Nếu là nhóm công việc, mở nhóm → cột phải → bật theo dõi.</li>';
    }).join('') + '</ul>';
  }
  $('rep-body').innerHTML = html;
}
$('rep-pick').onchange = function () { repId = Number($('rep-pick').value) || 0; refreshReport(); };
$('b-rep-run').onclick = async function () {
  $('b-rep-run').disabled = true;
  await api('/api/report/run', 'POST');
  repWasRunning = true;
  clearTimeout(repTimer);
  repTimer = setTimeout(refreshReport, 1500);
};

async function refreshDigestInfo() {
  var r;
  try { r = await api('/api/digest'); } catch (e) { return; }
  if (r.ok && $('digest-text').hidden) $('digest-info').textContent = digestInfoText(r);
}

$('proj-cards').onclick = function (e) {
  var b = e.target.closest('[data-open]');
  if (b) openThread(Number(b.getAttribute('data-open')), b.getAttribute('data-gid'));
};

// ── Săn khách: tin tuyển dụng + bài Facebook, chấm điểm theo công ty ──
// Tên công ty, nội dung bài là dữ liệu quét từ trang khác: luôn qua esc().
var hunt = null, huntTab = 'hot';
function safeUrl(u) { return String(u || '').indexOf('https://') === 0 ? esc(u) : '#'; }
function ago(iso) {
  if (!iso) return '';
  var d = (Date.now() - Date.parse(iso)) / 60000;
  if (d < 60) return Math.max(1, Math.round(d)) + ' phút trước';
  if (d < 1440) return Math.round(d / 60) + ' giờ trước';
  return Math.round(d / 1440) + ' ngày trước';
}
function huntOpen(x) { return !x.decision || x.newSinceDecision; }
async function refreshHunt() {
  var r = await api('/api/hunt/state');
  if (!r.ok) return;
  hunt = r;
  var hot = r.leads.filter(function (l) { return l.score >= r.hotScore && huntOpen(l); }).length;
  $('hunt-hot').hidden = !hot;
  $('hunt-hot').textContent = hot;
  $('b-hunt').title = 'Săn khách' + (hot ? ': ' + hot + ' tín hiệu nóng chưa xử lý' : '');
  if (view === 'hunt') renderHunt();
}
function srcHtml(s) {
  var st = s.status, isFb = s.id === 'facebook', dot = 'dot', msg = 'Chưa chạy lần nào', bad = false;
  if (isFb && !hunt.fb.enabled) msg = 'Đang tắt (FB_ENABLED=false)';
  else if (isFb && hunt.fb.groups === 0) msg = 'Chưa có nhóm nào trong config/nhom-facebook.txt';
  else if (st) {
    bad = !st.ok; dot = st.ok ? 'dot on' : 'dot bad';
    msg = (st.ok ? st.count + ' tin · ' + (st.message || '') : st.message) + ' · ' + ago(st.lastRun);
  }
  if (hunt.scanning === s.label) { dot = 'dot'; msg = 'Đang quét…'; bad = false; }
  return '<div class="src"><b><span class="' + dot + '"></span>' + esc(s.label) + '</b><div class="src-msg' + (bad ? ' bad' : '') + '">' + esc(msg) + '</div></div>';
}
function leadHtml(l) {
  var hot = l.score >= hunt.hotScore;
  var chips = '<span class="chip">' + esc(l.type) + '</span>'
    + (l.vertical ? '<span class="chip">' + esc(l.vertical) + '</span>' : '')
    + (l.existingCustomer ? '<span class="chip inv">KHÁCH CŨ</span>' : '')
    + (l.newSinceDecision ? '<span class="chip inv">CÓ TIN MỚI</span>' : '')
    + (l.decision && !l.newSinceDecision ? '<span class="chip">' + (l.decision.status === 'done' ? 'đã liên hệ' : 'đã bỏ qua') + '</span>' : '');
  var sig = l.signals.slice(0, 6).map(function (s) {
    return '<li><a href="' + safeUrl(s.url) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title) + '</a> <span class="meta">· ' + esc(s.source) + (s.location ? ' · ' + esc(s.location) : '') + ' · ' + ago(s.postedAt || s.foundAt) + '</span></li>';
  }).join('');
  var acts = huntOpen(l)
    ? '<button class="line" data-hk="' + esc(l.key) + '" data-hs="done">Đã liên hệ</button><button class="line" data-hk="' + esc(l.key) + '" data-hs="skip">Bỏ qua</button>'
    : '<button class="line" data-hk="' + esc(l.key) + '" data-hs="">Đưa lại vào danh sách</button>';
  return '<div class="lcard' + (hot ? ' hot' : '') + '"><div class="top"><div><div class="nm">' + esc(l.name) + '</div><div class="chips">' + chips + '</div></div><div class="sc">' + l.score + '</div></div>'
    + '<ul>' + l.reasons.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>'
    + '<div class="sub">Tin tuyển dụng</div><ul>' + sig + '</ul>'
    + '<div class="acts">' + acts + '</div></div>';
}
function postHtml(p) {
  var s = p.signal;
  var acts = huntOpen(p)
    ? '<button class="line" data-hk="' + esc(s.id) + '" data-hs="done">Đã liên hệ</button><button class="line" data-hk="' + esc(s.id) + '" data-hs="skip">Bỏ qua</button>'
    : '<button class="line" data-hk="' + esc(s.id) + '" data-hs="">Đưa lại vào danh sách</button>';
  return '<div class="lcard' + (p.score >= 40 ? ' hot' : '') + '"><div class="top"><div><div class="nm">' + esc(s.author || 'Không rõ người đăng') + '</div><div class="meta">trong ' + esc(s.company) + ' · ' + ago(s.foundAt) + '</div><div class="chips">' + p.matched.map(function (m) { return '<span class="chip">' + esc(m) + '</span>'; }).join('') + '</div></div><div class="sc">' + p.score + '</div></div>'
    + '<div class="post">' + esc(s.snippet || s.title) + '</div>'
    + '<div class="acts"><a href="' + safeUrl(s.url) + '" target="_blank" rel="noopener noreferrer"><button class="line">Mở bài gốc</button></a>' + acts + '</div></div>';
}
function renderHunt() {
  if (!hunt) return;
  var r = hunt;
  $('hunt-sub').textContent = (r.lastScanAt ? 'Quét gần nhất ' + ago(r.lastScanAt) : 'Chưa quét lần nào') + ' · tự quét mỗi ngày lúc ' + r.scanHour + 'h';
  $('b-scan-jobs').disabled = !!r.scanning;
  $('b-scan-fb').disabled = !!r.scanning || !r.fb.enabled || r.fb.groups === 0;
  $('hunt-note').innerHTML = r.configError ? '<div class="hunt-note">' + esc(r.configError) + '</div>'
    : r.scanning ? '<div class="hunt-note">Đang quét: ' + esc(r.scanning) + '… (trang tự cập nhật)</div>' : '';
  $('hunt-srcs').innerHTML = r.sources.map(srcHtml).join('');
  var hot = r.leads.filter(function (l) { return l.score >= r.hotScore && huntOpen(l); });
  var warm = r.leads.filter(function (l) { return l.score < r.hotScore && huntOpen(l); });
  var posts = r.posts.filter(huntOpen);
  var closed = r.leads.filter(function (l) { return !huntOpen(l); });
  var tabs = [['hot', 'Nóng', hot.length], ['warm', 'Theo dõi', warm.length], ['fb', 'Facebook', posts.length], ['closed', 'Đã xử lý', closed.length]];
  $('hunt-tabs').innerHTML = tabs.map(function (t) {
    return '<button data-ht="' + t[0] + '" class="' + (huntTab === t[0] ? 'on' : '') + '">' + t[1] + ' (' + t[2] + ')</button>';
  }).join('');
  var list = huntTab === 'hot' ? hot.map(leadHtml) : huntTab === 'warm' ? warm.map(leadHtml) : huntTab === 'fb' ? posts.map(postHtml) : closed.map(leadHtml);
  var empty = { hot: 'Chưa có công ty nóng. Bấm "Quét tuyển dụng ngay" hoặc đợi lịch quét sáng mai.', warm: 'Không có công ty nào ở mức theo dõi.', fb: 'Chưa có bài Facebook đáng xem.', closed: 'Chưa xử lý công ty nào.' }[huntTab];
  $('hunt-list').innerHTML = list.length ? list.join('') : '<div class="hunt-empty">' + empty + '</div>';
}
function showHunt() {
  view = 'hunt';
  $('mail-view').hidden = true; $('b-mail').classList.remove('active'); $('b-cal').classList.remove('active');
  $('hunt-view').hidden = false; hideMemory();
  $('overview').hidden = true;
  $('projects-view').hidden = true; $('b-projects').classList.remove('active');
  $('chat-head').hidden = true; $('msgs').hidden = true; $('composer').hidden = true; $('readonly').hidden = true;
  $('b-hunt').classList.add('active');
  $('b-overview').classList.remove('active');
  $('app').classList.add('in-chat', 'ov-mode');
  history.replaceState(null, '', '#hunt');
  renderHunt();
  refreshHunt();
}
$('b-hunt').onclick = function () { if (view === 'hunt') showChat(); else showHunt(); };
$('hunt-view').onclick = async function (e) {
  var b = e.target.closest('button');
  if (!b) return;
  if (b.hasAttribute('data-ht')) { huntTab = b.getAttribute('data-ht'); renderHunt(); return; }
  if (b.hasAttribute('data-hk')) {
    b.disabled = true;
    var r = await api('/api/hunt/decide', 'POST', { key: b.getAttribute('data-hk'), status: b.getAttribute('data-hs') || null });
    if (!r.ok) alert('Không lưu được: ' + (r.error || r._status));
    refreshHunt();
    return;
  }
  if (b.id === 'b-scan-jobs' || b.id === 'b-scan-fb') {
    var fb = b.id === 'b-scan-fb';
    var s = await api('/api/hunt/scan', 'POST', { jobs: !fb, fb: fb });
    if (!s.ok) alert(s.error || 'Lỗi ' + s._status);
    setTimeout(refreshHunt, 800);
  }
};

// ── Mail · Lịch (Gmail + Google Calendar của chủ máy) ──
var gState = null;
var gOpen = null;   // thread đang đọc
// Tài khoản Google đang xem (nối được nhiều tài khoản). Trống = tài khoản chính.
var gAcct = '';
try { gAcct = localStorage.getItem('gAcct') || ''; } catch (e) {}
function gq(path) { return gAcct ? path + (path.indexOf('?') < 0 ? '?' : '&') + 'acct=' + encodeURIComponent(gAcct) : path; }
async function gConnect() {
  var r = await api('/api/google/connect', 'POST');
  if (r.ok) location.href = r.url; else alert(r.error || 'Lỗi ' + r._status);
}
var TZVN = { timeZone: 'Asia/Ho_Chi_Minh' };
function showMail(cal) {
  view = cal ? 'cal' : 'mail';
  $('hunt-view').hidden = true; $('b-hunt').classList.remove('active'); hideMemory();
  $('overview').hidden = true; $('b-overview').classList.remove('active');
  $('projects-view').hidden = true; $('b-projects').classList.remove('active');
  $('chat-head').hidden = true; $('msgs').hidden = true; $('composer').hidden = true; $('readonly').hidden = true;
  $('mail-view').hidden = false; $('b-mail').classList.toggle('active', !cal); $('b-cal').classList.toggle('active', !!cal);
  $('g-title').textContent = cal ? 'Lịch' : 'Mail';
  $('g-mailcol').hidden = !!cal; $('g-calcol').hidden = !cal; $('b-g-compose').hidden = !!cal;
  $('app').classList.add('in-chat', 'ov-mode');
  history.replaceState(null, '', cal ? '#cal' : '#mail');
  if (!$('ge-date').value) $('ge-date').value = new Date().toLocaleDateString('en-CA', TZVN);
  refreshGoogle();
}
$('b-mail').onclick = function () { if (view === 'mail') showChat(); else showMail(false); };
$('b-cal').onclick = function () { if (view === 'cal') showChat(); else showMail(true); };
function gWhen(iso) {
  var d = new Date(iso), now = new Date();
  var same = d.toLocaleDateString('en-CA', TZVN) === now.toLocaleDateString('en-CA', TZVN);
  return same ? d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }) :
    d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
}
function evDay(e) { return e.allDay ? e.start : new Date(e.start).toLocaleDateString('en-CA', TZVN); }
function evTime(e) {
  if (e.allDay) return 'Cả ngày';
  var o = { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' };
  return new Date(e.start).toLocaleTimeString('vi-VN', o) + '–' + new Date(e.end).toLocaleTimeString('vi-VN', o);
}
function evClass(e) {
  if (e.allDay) return '';
  var now = Date.now(), s = Date.parse(e.start), en = Date.parse(e.end);
  if (s <= now && now < en) return ' now';
  if (s > now && s - now < 2 * 3600000) return ' soon';
  return '';
}
function hm(iso) { return new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }); }
function evHtml(e, full) {
  var cls = evClass(e);
  if (!e.allDay && Date.parse(e.end) <= Date.now()) cls = ' past';
  var tm = e.allDay ? '<b>Cả ngày</b>' : '<b>' + hm(e.start) + '</b><span>' + hm(e.end) + '</span>';
  var sub = '';
  if (e.location) sub += '<div class="sub">' + ic('pin', true) + esc(e.location) + '</div>';
  if (e.organizer || e.attendees > 1) sub += '<div class="sub">' + ic('users', true) + esc([e.organizer ? e.organizer + ' mời' : '', e.attendees > 1 ? e.attendees + ' người' : ''].filter(Boolean).join(' · ')) + '</div>';
  var tags = '';
  if (cls === ' now') tags += '<span class="tag now">Đang diễn ra</span>';
  if (cls === ' soon') tags += '<span class="tag soon">Sau ' + Math.max(1, Math.round((Date.parse(e.start) - Date.now()) / 60000)) + ' phút</span>';
  if (e.myResponse === 'needsAction') tags += '<span class="tag ask">Chưa trả lời</span>';
  var acts = '';
  if (e.meet && cls !== ' past') acts += '<a class="btn' + (cls === ' now' || cls === ' soon' ? ' dark' : '') + '" href="' + esc(e.meet) + '" target="_blank" rel="noopener">' + ic('video', true) + 'Meet</a>';
  if (full) {
    if (e.myResponse === 'needsAction' || e.myResponse === 'tentative') acts += '<button class="line" data-rsvp="accepted" data-ev="' + esc(e.id) + '">Đi</button><button class="line" data-rsvp="declined" data-ev="' + esc(e.id) + '">Không đi</button>';
    if (e.link) acts += '<a class="btn" href="' + esc(e.link) + '" target="_blank" rel="noopener" title="Mở trong Google Calendar">Mở</a>';
    if (!e.organizer) acts += '<button class="line" data-del="' + esc(e.id) + '" title="Xoá lịch">' + ic('close', true) + '</button>';
  }
  return '<div class="ev' + cls + '"><div class="tm">' + tm + '</div><div><div class="tt">' + esc(e.title) + '</div>' + sub + (tags ? '<div>' + tags + '</div>' : '') + '</div>' +
    (acts ? '<div class="acts">' + acts + '</div>' : '') + '</div>';
}
var WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
function addDays(d, n) { return new Date(Date.parse(d + 'T12:00:00+07:00') + n * 86400000).toLocaleDateString('en-CA', TZVN); }
function renderCalendar(events) {
  var today = new Date().toLocaleDateString('en-CA', TZVN), tomorrow = addDays(today, 1), week = addDays(today, 7);
  var byDay = {};
  events.forEach(function (e) { var d = evDay(e); (byDay[d] = byDay[d] || []).push(e); });
  var count = function (f) { return events.filter(f).length; };
  var stat = function (v, l) { return '<div class="kpi"><div class="v">' + v + '</div><div class="l">' + l + '</div></div>'; };
  $('g-calstats').innerHTML = stat(count(function (e) { return evDay(e) === today && (e.allDay || Date.parse(e.end) > Date.now()); }), 'còn lại hôm nay') +
    stat((byDay[tomorrow] || []).length, 'ngày mai') +
    stat(count(function (e) { return evDay(e) < week; }), '7 ngày tới') +
    stat(count(function (e) { return e.myResponse === 'needsAction'; }), 'lời mời chờ trả lời');
  var days = Object.keys(byDay);
  if (days.indexOf(today) < 0) days.push(today);
  days.sort();
  $('g-events').innerHTML = days.map(function (d) {
    var dt = new Date(d + 'T12:00:00+07:00');
    var label = d === today ? 'Hôm nay' : d === tomorrow ? 'Ngày mai' : '';
    var list = byDay[d] || [];
    return '<div class="cday' + (d === today ? ' today' : '') + '"><div class="cdate"><span class="wd">' + WD[dt.getUTCDay()] + '</span><span class="dn">' + d.slice(8, 10) + '</span><span class="mo">th ' + Number(d.slice(5, 7)) + '</span></div>' +
      '<div class="cevs">' + (label ? '<div class="clabel">' + label + '</div>' : '') +
      (list.length ? list.map(function (e) { return evHtml(e, true); }).join('') : '<div class="cempty">Không có lịch.</div>') + '</div></div>';
  }).join('');
}
function renderGoogle() {
  var g = gState;
  var accts = (g && g.accounts) || [];
  // Chấm đỏ trên menu = cộng mọi tài khoản.
  var unread = accts.reduce(function (n, a) { return n + a.unread; }, 0);
  $('mail-unread').hidden = !unread;
  $('mail-unread').textContent = unread || '';
  var inv = accts.reduce(function (n, a) { return n + a.invites; }, 0);
  $('cal-invites').hidden = !inv;
  $('cal-invites').textContent = inv;
  $('cal-invites').title = inv + ' lời mời chưa trả lời';
  if ((view !== 'mail' && view !== 'cal') || !g) return;
  $('g-accts').hidden = accts.length < 2;
  $('g-accts').innerHTML = accts.map(function (a) {
    var n = view === 'cal' ? a.invites : a.unread;
    return '<button data-acct="' + esc(a.email) + '"' + (a.email === g.email ? ' class="on"' : '') + (a.error ? ' title="' + esc(a.error) + '"' : '') + '>' +
      esc(a.email.split('@')[0]) + (n ? ' · ' + n : '') + (a.error ? ' ⚠' : '') + '</button>';
  }).join('');
  $('g-acts').hidden = !g.connected;
  $('g-main').hidden = !g.connected;
  $('g-setup').hidden = g.connected;
  if (!g.configured) {
    $('g-sub').textContent = 'Chưa bật.';
    $('g-setup').innerHTML = '<div class="ovw" style="margin-top:16px;line-height:1.6">Cần một OAuth client của Google:<br>1. console.cloud.google.com → tạo project → bật <b>Gmail API</b> và <b>Google Calendar API</b>.<br>2. OAuth consent screen → chọn <b>Internal</b> nếu là Google Workspace (không thì External và thêm email của bạn vào Test users).<br>3. Credentials → Create OAuth client ID → loại <b>Desktop app</b>.<br>4. Đặt GOOGLE_CLIENT_ID và GOOGLE_CLIENT_SECRET vào .env rồi khởi động lại cổng.</div>';
    return;
  }
  if (!g.connected) {
    $('g-sub').textContent = g.error || 'Chưa kết nối tài khoản Google.';
    $('g-setup').innerHTML = '<p style="margin-top:16px"><button class="solid" id="b-g-connect">Kết nối Google</button></p><p class="muted">Làm trên chính máy đang chạy cổng (Google chỉ cho quay về 127.0.0.1). Cổng xin quyền đọc / gửi Gmail và xem / tạo lịch. Token được mã hoá, chỉ nằm trên máy này.</p>';
    $('b-g-connect').onclick = gConnect;
    return;
  }
  $('g-sub').textContent = g.email + (g.syncedAt ? ' · đọc lúc ' + hhmm(new Date(g.syncedAt)) : '') + (g.error ? ' · Lỗi: ' + g.error : '');
  if (!gSearch) { inboxHead(); renderMailList(g.inbox, 'Hộp thư đến trống.'); }
  renderCalendar(g.events);
}
var gSearch = null;
function nf(n) { return Number(n).toLocaleString('vi-VN'); }
function inboxHead() {
  var c = gState && gState.inboxCount;
  $('g-inbox-h').innerHTML = 'Hộp thư đến' + (c ? ' <span class="muted" style="font-size:13px;font-weight:400">· ' + nf(c.threads) + ' cuộc thư (' + nf(c.messages) + ' email) · ' + nf(c.unread) + ' chưa đọc' + (c.threads > gState.inbox.length ? ' · đang hiện ' + gState.inbox.length + ' mới nhất' : '') + '</span>' : '');
}
function renderMailList(list, empty) {
  $('g-threads').innerHTML = list.length ? list.map(function (t) {
    return '<button class="mt' + (t.unread ? ' unread' : '') + '" data-th="' + esc(t.id) + '"><div class="top"><span class="fr">' + esc(t.from) + (t.count > 1 ? ' <span class="muted">' + t.count + '</span>' : '') + '</span><span class="at">' + gWhen(t.at) + '</span></div>' +
      '<div class="sj">' + esc(t.subject) + '</div><div class="sn">' + esc(t.snippet) + '</div></button>';
  }).join('') : '<p class="muted">' + esc(empty) + '</p>';
}
async function searchMail() {
  var q = $('g-q').value.trim();
  if (!q) { gSearch = null; inboxHead(); if (gState) renderMailList(gState.inbox, 'Hộp thư đến trống.'); return; }
  gSearch = q;
  $('g-inbox-h').textContent = 'Kết quả tìm: ' + q;
  $('g-threads').innerHTML = '<p class="muted">Đang tìm…</p>';
  var r = await api(gq('/api/google/search?q=' + encodeURIComponent(q)));
  if (gSearch !== q) return;
  if (!r.ok) { $('g-threads').innerHTML = '<p class="muted">' + esc(r.error || 'Lỗi') + '</p>'; return; }
  $('g-inbox-h').innerHTML = 'Kết quả tìm: ' + esc(q) + ' <span class="muted" style="font-size:13px;font-weight:400">· ' + (r.total > r.threads.length ? 'khoảng ' + nf(r.total) + ' cuộc thư, đang hiện ' + r.threads.length : nf(r.threads.length) + ' cuộc thư') + '</span>';
  renderMailList(r.threads, 'Không thấy thư nào khớp. Xoá ô tìm để quay lại hộp thư.');
}
$('b-g-q').onclick = searchMail;
$('g-q').onkeydown = function (e) { if (e.key === 'Enter') searchMail(); };
async function refreshGoogle() {
  var r;
  try { r = await api(gq('/api/google/state')); } catch (e) { return; }
  if (!r.ok) return;
  gState = r;
  // Tài khoản đã chọn bị ngắt → quay về tài khoản chính.
  if (gAcct && r.email !== gAcct) setAcct('');
  renderGoogle();
}
function setAcct(email) {
  gAcct = email;
  try { if (email) localStorage.setItem('gAcct', email); else localStorage.removeItem('gAcct'); } catch (e) {}
}
$('g-accts').onclick = function (e) {
  var b = e.target.closest('button[data-acct]');
  if (!b || b.dataset.acct === (gState && gState.email)) return;
  setAcct(b.dataset.acct);
  gSearch = null; $('g-q').value = '';
  closeMail();
  refreshGoogle();
};
$('b-g-add').onclick = function () {
  if (confirm('Nối thêm tài khoản Google? Trang Google sẽ hỏi chọn tài khoản — chọn tài khoản mới (vd sales@congty.com), tick đủ các ô quyền. Làm trên chính máy Mac này.')) gConnect();
};
async function openMail(id) {
  gOpen = id;
  $('g-inbox').hidden = true; $('g-compose').hidden = true; $('g-reader').hidden = false;
  $('g-reader').innerHTML = '<p class="muted">Đang mở thư…</p>';
  var r = await api(gq('/api/google/mail/' + encodeURIComponent(id)));
  if (gOpen !== id) return;
  if (!r.ok) { $('g-reader').innerHTML = '<p class="muted">' + esc(r.error || 'Không mở được') + '</p>'; return; }
  var multi = r.messages.some(function (m) { return (m.cc || '').length || (m.to || '').indexOf(',') >= 0; });
  $('g-reader').innerHTML = '<div class="row" style="margin-bottom:12px"><button class="line" id="b-g-back">' + ic('back', true) + 'Hộp thư</button>' +
    '<a class="line" style="font-size:13px" href="https://mail.google.com/mail/?authuser=' + encodeURIComponent(gState.email) + '#all/' + esc(id) + '" target="_blank" rel="noopener">Mở trong Gmail</a></div>' +
    '<h3>' + esc(r.subject || '(không tiêu đề)') + '</h3>' +
    r.messages.map(function (m, i) {
      return '<div class="mm' + (m.fromMe ? ' me' : '') + '"><div class="hd"><b>' + esc(m.from) + '</b> · ' + new Date(m.at).toLocaleString('vi-VN', TZVN) +
        '<br>Tới: ' + esc(m.to) + (m.cc ? '<br>Cc: ' + esc(m.cc) : '') + '</div><div class="bd">' + esc(m.body) + '</div>' +
        (m.fromMe ? '<div class="row" style="margin-top:8px"><button class="line" data-resend="' + i + '">Gửi lại cho người khác</button><button class="line" data-savetpl="' + i + '">Lưu làm thư mẫu</button></div>' : '') + '</div>';
    }).join('') +
    '<div class="gform"><textarea id="g-reply" rows="6" placeholder="Trả lời…"></textarea><div class="row"><button class="solid" id="b-g-reply">Trả lời</button>' +
    (multi ? '<button class="line" id="b-g-replyall">Trả lời tất cả</button>' : '') + '<span class="muted" id="g-reply-msg"></span></div></div>';
  $('b-g-back').onclick = closeMail;
  $('g-reader').onclick = function (e) {
    var b = e.target.closest('[data-resend],[data-savetpl]');
    if (!b) return;
    var m = r.messages[Number(b.dataset.resend || b.dataset.savetpl)];
    var subj = (r.subject || '').replace(/^(re|fwd?):[ ]*/i, '');
    var body = String(m.body || '').split(QUOTE_RE)[0].trim();
    if (b.dataset.resend) openCompose({ subject: subj, body: body });
    else tplEdit({ name: subj, subject: subj, body: body, grp: 'khac' });
  };
  var send = async function (all) {
    var text = $('g-reply').value.trim();
    if (!text) return;
    if (!confirm(all ? 'Gửi trả lời cho TẤT CẢ người trong thư?' : 'Gửi trả lời?')) return;
    $('b-g-reply').disabled = true;
    var s = await api(gq('/api/google/send'), 'POST', { threadId: id, body: text, all: all });
    $('b-g-reply').disabled = false;
    if (!s.ok) { $('g-reply-msg').textContent = 'Chưa gửi được: ' + (s.error || s._status); return; }
    openMail(id);
  };
  $('b-g-reply').onclick = function () { send(false); };
  if (multi) $('b-g-replyall').onclick = function () { send(true); };
  refreshGoogle();
}
function closeMail() {
  gOpen = null;
  $('g-reader').hidden = true; $('g-reader').innerHTML = ''; $('g-inbox').hidden = false;
}
$('g-threads').onclick = function (e) {
  var b = e.target.closest('[data-th]');
  if (b) openMail(b.getAttribute('data-th'));
};
// ── Thư mẫu (mail-templates.ts): thư hay gửi lại. Đã gửi gì cho ai thì xem ở Bộ nhớ chung. ──
var tplState = null;
// Cắt phần trích thư cũ khi gửi lại / lưu mẫu (không dùng gạch ngược trong file này).
var QUOTE_RE = new RegExp(String.fromCharCode(10) + '(?:On .+ wrote:|Vào .+ đã viết:|-- ?Forwarded|-----Original)');
async function loadTpls() {
  var r = await api('/api/mail-templates');
  if (r.ok) tplState = r;
  var sel = $('gc-tpl'), cur = sel.value;
  sel.innerHTML = '<option value="">Dùng thư mẫu… (không bắt buộc)</option>' + (tplState ? tplState.groups.map(function (g) {
    var ts = tplState.templates.filter(function (t) { return t.grp === g.key; });
    return ts.length ? '<optgroup label="' + esc(g.label) + '">' + ts.map(function (t) { return '<option value="' + t.id + '">' + esc(t.name) + '</option>'; }).join('') + '</optgroup>' : '';
  }).join('') : '');
  sel.value = cur;
  $('b-g-tpl').textContent = 'Thư mẫu' + (tplState && tplState.templates.length ? ' (' + tplState.templates.length + ')' : '');
  if (!$('g-tpls').hidden) renderTpls();
}
function openCompose(pre) {
  closeMail(); $('g-tpls').hidden = true; $('g-inbox').hidden = false;
  $('g-compose').hidden = false; $('gc-msg').textContent = ''; $('gc-save').checked = false;
  if (pre) {
    $('gc-tpl').value = pre.tplId ? String(pre.tplId) : '';
    if (pre.subject != null) $('gc-subj').value = pre.subject;
    if (pre.body != null) $('gc-body').value = pre.body;
  }
  $('gc-to').focus();
  loadTpls();
}
async function applyTpl() {
  var id = $('gc-tpl').value;
  if (!id) return;
  if (($('gc-body').value.trim() || $('gc-subj').value.trim()) && $('gc-tpl').dataset.applied !== id && !confirm('Thay tiêu đề và nội dung đang viết bằng thư mẫu?')) { $('gc-tpl').value = ''; return; }
  var r = await api('/api/mail-templates/' + id + '/fill?to=' + encodeURIComponent($('gc-to').value));
  if (!r.ok) { $('gc-msg').textContent = r.error || 'Lỗi'; return; }
  $('gc-subj').value = r.subject; $('gc-body').value = r.body; $('gc-tpl').dataset.applied = id;
  $('gc-msg').textContent = r.who ? 'Đã điền theo ' + r.who + '.' : (/[{](ten|cong_ty|chuc_danh|ho_ten)[}]/.test(r.body + r.subject) ? 'Chưa biết người nhận — còn {…} cần điền tay.' : '');
}
$('gc-tpl').onchange = applyTpl;
// Đổi người nhận sau khi đã chọn mẫu → điền lại tên nếu nội dung chưa sửa gì.
$('gc-to').onblur = function () { if ($('gc-tpl').value && /[{](ten|cong_ty|chuc_danh|ho_ten)[}]/.test($('gc-body').value + $('gc-subj').value)) applyTpl(); };
$('b-g-compose').onclick = function () { openCompose(); };
$('b-gc-cancel').onclick = function () { $('g-compose').hidden = true; $('gc-tpl').value = ''; $('gc-tpl').dataset.applied = ''; };
$('b-gc-send').onclick = async function () {
  var body = { to: $('gc-to').value, cc: $('gc-cc').value, subject: $('gc-subj').value, body: $('gc-body').value, templateId: Number($('gc-tpl').value) || undefined };
  if (!body.to.trim() || !body.body.trim()) { alert('Cần người nhận và nội dung.'); return; }
  if (/[{](ten|cong_ty|chuc_danh|ho_ten)[}]/.test(body.subject + body.body) && !confirm('Thư còn chỗ {…} chưa điền. Vẫn gửi?')) return;
  if (!confirm('Gửi thư tới ' + body.to + '?')) return;
  $('b-gc-send').disabled = true;
  var r = await api(gq('/api/google/send'), 'POST', body);
  $('b-gc-send').disabled = false;
  if (!r.ok) { alert('Chưa gửi được: ' + (r.error || r._status)); return; }
  if ($('gc-save').checked) tplEdit({ name: body.subject, subject: body.subject, body: body.body, grp: 'khac' });
  ['gc-to', 'gc-cc', 'gc-subj', 'gc-body'].forEach(function (k) { $(k).value = ''; });
  $('gc-tpl').value = ''; $('gc-tpl').dataset.applied = '';
  $('g-compose').hidden = true;
  loadTpls();
};
function showTpls() {
  closeMail(); $('g-compose').hidden = true; $('g-inbox').hidden = true; $('g-tpls').hidden = false;
  renderTpls(); loadTpls();
}
function renderTpls() {
  var st = tplState, html = '<div class="row" style="margin-bottom:12px"><button class="line" id="b-tpl-back">' + ic('back', true) + 'Hộp thư</button><button class="solid" id="b-tpl-new">' + ic('plus', true) + 'Thêm mẫu</button></div>' +
    '<h3>Thư mẫu</h3><p class="muted" style="font-size:13px;margin-top:0">Thư hay gửi lại. Bấm "Dùng" là mở thư mới đã điền sẵn. Muốn xem đã gửi gì cho ai thì tìm người đó ở tab Bộ nhớ chung.</p><div id="tpl-form"></div>';
  if (!st) html += '<p class="muted">Đang tải…</p>';
  else if (!st.templates.length) html += '<p class="muted">Chưa có mẫu nào. Mở một thư anh đã gửi → "Lưu làm thư mẫu", hoặc bấm "Thêm mẫu".</p>';
  else st.groups.forEach(function (g) {
    var ts = st.templates.filter(function (t) { return t.grp === g.key; });
    if (!ts.length) return;
    html += '<div class="tpl-g">' + esc(g.label) + '</div>' + ts.map(function (t) {
      return '<div class="tpl"><div class="top"><b>' + esc(t.name) + '</b><span class="muted" style="font-size:12px">' + (t.uses ? 'dùng ' + t.uses + ' lần' : 'chưa dùng') + (t.byAi ? ' · AI soạn' : '') + '</span>' +
        '<button class="solid" data-tuse="' + t.id + '">Dùng</button><button class="line" data-tedit="' + t.id + '">Sửa</button><button class="line" data-tdel="' + t.id + '">Xoá</button></div>' +
        '<div class="sn">' + esc(t.subject || '(không tiêu đề)') + ' — ' + esc(t.body.slice(0, 140)) + '</div>' + (t.note ? '<div class="sn">' + esc(t.note) + '</div>' : '') + '</div>';
    }).join('');
  });
  $('g-tpls').innerHTML = html;
}
function tplEdit(t) {
  if ($('g-tpls').hidden) showTpls();
  var st = tplState;
  $('tpl-form').innerHTML = '<div class="gform" style="margin-bottom:16px;border:1px solid var(--hair);border-radius:var(--r);padding:12px">' +
    '<input id="tf-name" placeholder="Tên mẫu — vd: Giới thiệu TryOh cho Trade Marketing" value="' + esc(t.name || '') + '">' +
    '<select id="tf-grp">' + (st ? st.groups : [{ key: 'khac', label: 'Khác' }]).map(function (g) { return '<option value="' + g.key + '"' + (g.key === (t.grp || 'khac') ? ' selected' : '') + '>' + esc(g.label) + '</option>'; }).join('') + '</select>' +
    '<input id="tf-subj" placeholder="Tiêu đề" value="' + esc(t.subject || '') + '">' +
    '<textarea id="tf-body" rows="10" placeholder="Nội dung — dùng {ten}, {cong_ty}, {chuc_danh}">' + esc(t.body || '') + '</textarea>' +
    '<input id="tf-note" placeholder="Ghi chú: gửi khi nào, nhớ đính kèm file gì" value="' + esc(t.note || '') + '">' +
    '<div class="row"><button class="solid" id="b-tf-save">Lưu mẫu</button><button class="line" id="b-tf-cancel">Huỷ</button><span class="muted" id="tf-msg"></span></div></div>';
  $('tf-name').focus();
  $('b-tf-cancel').onclick = function () { $('tpl-form').innerHTML = ''; };
  $('b-tf-save').onclick = async function () {
    var b = { name: $('tf-name').value, grp: $('tf-grp').value, subject: $('tf-subj').value, body: $('tf-body').value, note: $('tf-note').value };
    if (!b.name.trim() || !b.body.trim()) { $('tf-msg').textContent = 'Cần tên và nội dung.'; return; }
    if (!t.id && tplState && tplState.templates.some(function (x) { return x.name.toLowerCase() === b.name.trim().toLowerCase(); }) && !confirm('Đã có mẫu tên này. Ghi đè?')) return;
    var r = await api('/api/mail-templates' + (t.id ? '/' + t.id : ''), 'POST', b);
    if (!r.ok) { $('tf-msg').textContent = r.error || 'Lỗi'; return; }
    $('tpl-form').innerHTML = '';
    loadTpls();
  };
}
$('b-g-tpl').onclick = function () { if ($('g-tpls').hidden) showTpls(); else { $('g-tpls').hidden = true; $('g-inbox').hidden = false; } };
$('g-tpls').onclick = async function (e) {
  var b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'b-tpl-back') { $('g-tpls').hidden = true; $('g-inbox').hidden = false; return; }
  if (b.id === 'b-tpl-new') { tplEdit({}); return; }
  var t = tplState && tplState.templates.find(function (x) { return String(x.id) === (b.dataset.tuse || b.dataset.tedit || b.dataset.tdel); });
  if (!t) return;
  if (b.dataset.tuse) { openCompose({ tplId: t.id, subject: '', body: '' }); $('gc-tpl').dataset.applied = String(t.id); applyTpl(); }
  else if (b.dataset.tedit) tplEdit(t);
  else if (b.dataset.tdel) {
    if (!confirm('Xoá mẫu "' + t.name + '"?')) return;
    await api('/api/mail-templates/' + t.id, 'DELETE');
    loadTpls();
  }
};
$('b-g-sync').onclick = async function () {
  $('b-g-sync').disabled = true;
  var r = await api(gq('/api/google/sync'), 'POST');
  $('b-g-sync').disabled = false;
  if (r.ok) { gState = r; renderGoogle(); }
};
$('b-g-off').onclick = async function () {
  if (!confirm('Ngắt kết nối ' + (gState && gState.email || 'Google') + '? Cổng sẽ xoá token và thu hồi quyền của tài khoản này (các tài khoản khác giữ nguyên).')) return;
  await api(gq('/api/google/disconnect'), 'POST');
  closeMail();
  refreshGoogle();
};
$('g-events').onclick = async function (e) {
  var b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.rsvp) {
    b.disabled = true;
    var r = await api(gq('/api/google/events/' + encodeURIComponent(b.dataset.ev) + '/respond'), 'POST', { response: b.dataset.rsvp });
    if (!r.ok) alert(r.error || 'Lỗi');
    refreshGoogle();
  } else if (b.dataset.del) {
    if (!confirm('Xoá lịch này? Khách mời (nếu có) sẽ nhận thư huỷ.')) return;
    var d = await api(gq('/api/google/events/' + encodeURIComponent(b.dataset.del)), 'DELETE');
    if (!d.ok) alert(d.error || 'Lỗi');
    refreshGoogle();
  }
};
$('b-ge-add').onclick = async function () {
  var body = { title: $('ge-title').value, date: $('ge-date').value, time: $('ge-time').value, minutes: Number($('ge-min').value),
    location: $('ge-loc').value, attendees: $('ge-who').value, meet: $('ge-meet').checked };
  if (!body.title.trim() || !body.date) { $('ge-msg').textContent = 'Cần tên và ngày.'; return; }
  $('b-ge-add').disabled = true;
  var r = await api(gq('/api/google/events'), 'POST', body);
  $('b-ge-add').disabled = false;
  if (!r.ok) { $('ge-msg').textContent = 'Chưa tạo được: ' + (r.error || r._status); return; }
  $('ge-msg').textContent = 'Đã thêm.';
  ['ge-title', 'ge-time', 'ge-loc', 'ge-who'].forEach(function (k) { $(k).value = ''; });
  $('ge-meet').checked = false;
  refreshGoogle();
};
function homeGoogle() {
  var g = gState;
  if (!g || !g.connected) return '';
  var today = new Date().toLocaleDateString('en-CA', TZVN), now = Date.now();
  var evs = g.events.filter(function (e) { return evDay(e) === today && (e.allDay || Date.parse(e.end) > now); });
  var html = '<div class="gbox"><div class="row"><b>Lịch hôm nay</b><span class="muted">' + (g.unread ? '<a href="#mail" data-gomail>' + g.unread + ' thư chưa đọc</a> · ' : '') + '<a href="#cal" data-gocal>Xem lịch</a></span></div>';
  html += evs.length ? evs.map(function (e) { return evHtml(e, false); }).join('') : '<div class="muted" style="margin-top:4px">Không còn lịch nào hôm nay.</div>';
  return html + '</div>';
}
$('msgs').addEventListener('click', function (e) {
  if (e.target.closest('[data-gomail]')) { e.preventDefault(); showMail(false); }
  if (e.target.closest('[data-gocal]')) { e.preventDefault(); showMail(true); }
});

// ── Bộ nhớ chung: người, công ty, tiếp xúc, việc + Claude nhớ gì ──
var mem = null, memTab = 'home', memDetail = null, memClaude = null, memTimer = null;
var MEM_REL = { khach: 'khách hàng', lead: 'tiềm năng', doi_tac: 'đối tác', noi_bo: 'nội bộ', ban: 'bạn bè', khac: 'khác' };
var MEM_KIND = { linkedin: 'LinkedIn', email: 'Email', zalo: 'Zalo', whatsapp: 'WhatsApp', goi: 'Gọi', gap: 'Gặp', ghi_chu: 'Ghi chú', viec: 'Việc' };
var MEM_TYPE = { user: 'về anh', feedback: 'cách làm việc', project: 'dự án', reference: 'tham chiếu' };
var MEM_WHY = { linkedin: 'Mới gửi LinkedIn, chưa phản hồi', email: 'Chỉ có email qua lại', zalo: 'Có nhắn Zalo, chưa rõ là ai', khac: 'Chưa có lần tiếp xúc nào', bo: 'Anh đã bỏ' };
var MEM_STEPS = ['', 'Đã chạm', 'Quan tâm', 'Nhận bài toán', 'Báo giá', 'Đã chốt'];
var MEM_RANK = { new: 1, contacted: 1, tiep_can: 1, qualified: 2, quan_tam: 2, nhan_bai_toan: 3, de_xuat: 3, bao_gia: 4, dam_phan: 4, won: 5, chot: 5 };
function memRank(s) { return MEM_RANK[s] || (s ? 1 : 0); }
function stageLabel(s) { return s ? (MEM_STEPS[memRank(s)] || s) : ''; }
function dmyv(iso) { return iso ? new Date(iso).toLocaleDateString('vi-VN') : ''; }
function hideMemory() { $('wa-view').hidden = true; $('b-wa').classList.remove('active'); $('calls-view').hidden = true; $('b-calls').classList.remove('active'); $('memory-view').hidden = true; $('b-memory').classList.remove('active'); $('funnel-view').hidden = true; $('b-funnel').classList.remove('active'); $('mkt-view').hidden = true; $('b-mkt').classList.remove('active'); $('social-view').hidden = true; $('b-fb').classList.remove('active'); $('b-li').classList.remove('active'); }
async function refreshMemory() {
  var r = await api('/api/memory?q=' + encodeURIComponent($('mem-q').value));
  if (!r.ok) { $('mem-list').innerHTML = '<div class="hunt-empty">Không tải được: ' + esc(r.error || r._status) + '</div>'; return; }
  mem = r;
  if (memTab === 'claude' && !memClaude) await loadClaudeMemory();
  renderMemory();
}
async function loadClaudeMemory() {
  var r = await api('/api/memory/claude');
  memClaude = r.ok ? r : { files: [], dir: '' };
}
function memAgo(iso) { return iso ? ago(iso) : 'chưa tiếp xúc'; }
function initials(name) {
  var w = String(name || '?').replace(/[()]/g, ' ').trim().split(/ +/).filter(Boolean);
  return ((w.length > 1 ? w[w.length - 1][0] : '') + (w[0] ? w[0][0] : '?')).toUpperCase();
}
function ladder(rank) {
  var h = '<div class="mz-ladder" title="' + esc(MEM_STEPS[rank] || 'Chưa có bước nào') + '">';
  for (var i = 1; i <= 5; i++) h += '<i class="' + (i <= rank ? 'on' : '') + '"></i>';
  return h + '</div>';
}
function spark(weeks) {
  var max = Math.max.apply(null, weeks.concat([1]));
  return '<div class="mz-spark" title="Số lần chạm mỗi tuần, 8 tuần gần nhất">' + weeks.map(function (n) {
    return '<i class="' + (n ? '' : 'z') + '" style="height:' + (n ? Math.max(15, Math.round(n / max * 100)) : 8) + '%"></i>';
  }).join('') + '</div>';
}
function zoneCard(z) {
  var dots = z.people.slice(0, 14).map(function (p) { return '<i class="' + (p.verified ? 'v' : '') + '" title="' + esc(p.name + (p.verified ? '' : ' · chưa phản hồi')) + '"></i>'; }).join('')
    + (z.people.length > 14 ? '<span class="meta">+' + (z.people.length - 14) + '</span>' : '');
  var who = z.people.filter(function (p) { return p.verified; }).slice(0, 2).map(function (p) { return p.name; }).join(', ');
  return '<div class="mz-card' + (z.verified ? '' : ' cold') + '" data-mo="' + z.id + '">'
    + '<div class="mz-h"><b>' + esc(z.name) + '</b>' + (z.pinned ? '<span title="Anh đặt làm vùng">★</span>' : '') + '</div>'
    + '<div>' + ladder(z.stageRank) + '<div class="meta" style="margin-top:4px">' + esc(MEM_STEPS[z.stageRank] || 'Chưa có bước nào') + (z.kind ? ' · ' + esc(z.kind) : '') + '</div></div>'
    + '<div class="mz-dots">' + dots + '</div>'
    + '<div class="meta">' + (z.verified ? '<b style="color:var(--ink)">' + z.verified + ' quan hệ</b>' + (who ? ' (' + esc(who) + ')' : '') : 'Chưa ai phản hồi') + (z.pending ? ' · ' + z.pending + ' đang chờ' : '') + '</div>'
    + spark(z.weeks)
    + '<div class="meta mz-last">' + (z.lastAt ? esc(ago(z.lastAt)) + ' · ' + esc(z.lastTitle) : 'Chưa có lần chạm nào') + '</div>'
    + (z.openTasks ? '<div><span class="chip' + (z.verified ? ' inv' : '') + '">' + z.openTasks + ' việc mở</span></div>' : '')
    + '</div>';
}
function personRow(p, actions) {
  var sub = [p.title, p.org].filter(Boolean).join(' · ');
  var st = stageLabel(p.stage);
  return '<div class="mp-row' + (p.verified ? '' : ' cold') + '" data-mp="' + p.id + '">'
    + '<span class="mp-av' + (p.verified ? '' : ' p') + '">' + esc(initials(p.name)) + '</span>'
    + '<div class="mp-b"><div class="mp-n">' + esc(p.name)
    + (st && p.relation !== 'noi_bo' ? ' <span class="chip">' + esc(st) + '</span>' : '')
    + (p.openTasks && p.verified ? ' <span class="chip inv">' + p.openTasks + ' việc</span>' : '') + '</div>'
    + (sub ? '<div class="meta">' + esc(sub) + '</div>' : '')
    + '<div class="meta">' + esc(memAgo(p.lastAt)) + (p.lastTitle ? ' · ' + esc(p.lastTitle) : '') + '</div></div>'
    + (actions ? '<div class="mp-act">' + actions + '</div>' : '')
    + '</div>';
}
function pinButtons(p) {
  if (p.pin === -1) return '<button class="line" data-mpin="' + p.id + ':0">Khôi phục</button>';
  return '<button class="line" data-mpin="' + p.id + ':1" title="Đã có quan hệ thật, hiện trên bộ nhớ chính">Đưa lên</button>'
    + '<button data-mpin="' + p.id + ':-1" title="Không liên quan, giữ trong máy nhưng không nhắc nữa">Bỏ</button>';
}
function eventRow(e, showWho) {
  var who = '';
  if (showWho && e.personId) who = '<a href="#" data-mp="' + e.personId + '">' + esc(e.person) + '</a>';
  if (showWho && e.orgId) who += (who ? ' · ' : '') + '<a href="#" data-mo="' + e.orgId + '">' + esc(e.org) + '</a>';
  var task = e.kind === 'viec' ? '<input type="checkbox" data-me="' + e.id + '"' + (e.status === 'done' ? ' checked' : '') + '> ' : '';
  return '<li class="mem-ev"><div class="mem-ev-h">' + task + '<span class="chip">' + esc(MEM_KIND[e.kind] || e.kind) + '</span> <b>' + esc(e.title) + '</b>'
    + (e.due ? ' <span class="meta">· hạn ' + esc(e.due.split('-').reverse().join('/')) + '</span>' : '') + '</div>'
    + '<div class="meta">' + esc(dmyv(e.at)) + (who ? ' · ' + who : '') + (e.byAi ? ' · Claude ghi' : '')
    + ' · <a href="#" data-mdel="event:' + e.id + '">xoá</a></div>'
    + (e.body ? '<div class="post">' + esc(e.body) + '</div>' : '') + '</li>';
}
function claudeCard(f) {
  return '<div class="lcard"><div class="top"><div><div class="nm">' + esc(f.name) + '</div><div class="meta">' + esc(f.description) + '</div>'
    + '<div class="chips"><span class="chip">' + esc(MEM_TYPE[f.type] || f.type || 'ghi nhớ') + '</span><span class="chip">' + esc(f.project) + '</span></div></div>'
    + '<div class="meta" style="text-align:right">sửa ' + esc(ago(f.modifiedAt)) + '</div></div>'
    + '<details><summary class="meta" style="cursor:pointer;margin-top:8px">Xem nội dung</summary><div class="post">' + esc(f.body) + '</div></details></div>';
}
function memField(label, key, val, wide) {
  return '<label class="mem-f' + (wide ? ' wide' : '') + '"><span>' + label + '</span>' + (wide
    ? '<textarea data-k="' + key + '" rows="4">' + esc(val) + '</textarea>'
    : '<input data-k="' + key + '" value="' + esc(val) + '">') + '</label>';
}
function memSect(title, count, body, extra) {
  return '<section class="mem-sec"><h3>' + title + (count != null ? ' <span class="meta">' + count + '</span>' : '') + (extra || '') + '</h3>' + body + '</section>';
}
function renderMemDetail() {
  var d = memDetail;
  if (!d) return '';
  var html = '<div class="mem-detail"><div class="row" style="justify-content:space-between"><a href="#" data-mback="1">← Quay lại</a>';
  if (d.person) {
    var p = d.person;
    html += '<a href="#" data-mdel="person:' + p.id + '">Xoá người này</a></div>'
      + '<div class="mp-hero"><span class="mp-av big' + (p.verified ? '' : ' p') + '">' + esc(initials(p.name)) + '</span><div style="flex:1;min-width:0">'
      + '<h2 style="margin:0">' + esc(p.name) + '</h2>'
      + '<div class="meta">' + esc([p.title, p.org].filter(Boolean).join(' · ')) + '</div>'
      + '<div class="chips" style="margin-top:6px">' + (p.relation ? '<span class="chip">' + esc(MEM_REL[p.relation] || p.relation) + '</span>' : '')
      + (p.stage ? '<span class="chip">' + esc(stageLabel(p.stage)) + '</span>' : '')
      + '<span class="chip' + (p.verified ? ' inv' : '') + '">' + (p.verified ? 'Có quan hệ' : 'Hộp chờ · ' + esc(MEM_WHY[p.why] || '')) + '</span></div></div>'
      + '<div class="mp-act">' + (p.verified ? (p.pin === 1 ? '<button class="line" data-mpin="' + p.id + ':0">Bỏ ghim</button>' : '<button class="line" data-mpin="' + p.id + ':-1">Bỏ khỏi bộ nhớ chính</button>') : pinButtons(p)) + '</div></div>'
      + ladder(memRank(p.stage))
      + '<details class="mem-edit"><summary>Sửa thông tin</summary>'
      + '<p class="meta">' + (p.byAi ? 'Claude ghi, anh chưa sửa' : 'Anh đã sửa tay, Claude chỉ điền ô trống') + ' · cập nhật ' + esc(dmyv(p.updatedAt)) + '</p>'
      + '<div class="mem-form" data-mform="person:' + p.id + '">'
      + memField('Tên', 'name', p.name) + memField('Chức danh', 'title', p.title) + memField('Công ty', 'org', p.org)
      + memField('Quan hệ (khach/lead/doi_tac/noi_bo/ban)', 'relation', p.relation) + memField('Bước phễu', 'stage', p.stage)
      + memField('Email', 'email', p.email) + memField('SĐT', 'phone', p.phone) + memField('LinkedIn', 'linkedin', p.linkedin)
      + memField('Zalo uid', 'zalo', p.zalo) + memField('Ghi chú', 'note', p.note, true)
      + '</div><div class="row" style="gap:8px;margin-top:8px"><button class="solid" data-msave="person:' + p.id + '">Lưu</button></div></details>'
      + '<div class="row" style="gap:8px;margin:12px 0;flex-wrap:wrap">'
      + (p.email ? '<span class="chip">' + esc(p.email) + '</span>' : '') + (p.phone ? '<span class="chip">' + esc(p.phone) + '</span>' : '')
      + (p.linkedin.indexOf('https://') === 0 ? '<a href="' + safeUrl(p.linkedin) + '" target="_blank" rel="noopener noreferrer"><button class="line">Mở LinkedIn</button></a>' : '')
      + (p.orgId ? '<button class="line" data-mo="' + p.orgId + '">Vùng ' + esc(p.org) + '</button>' : '') + '</div>'
      + (p.note ? '<div class="post mem-note">' + esc(p.note) + '</div>' : '');
    if (d.links.length) html += memSect('Quan hệ', d.links.length, '<ul class="mem-ul">' + d.links.map(function (l) {
      return '<li>' + esc(l.kind) + ': <a href="#" data-mp="' + l.other_id + '">' + esc(l.other) + '</a>' + (l.note ? ' <span class="meta">· ' + esc(l.note) + '</span>' : '') + '</li>';
    }).join('') + '</ul>');
    if (d.colleagues.length) html += memSect('Cùng công ty', d.colleagues.length, '<ul class="mem-ul">' + d.colleagues.map(function (c) {
      return '<li><span class="mz-dot' + (c.verified ? ' v' : '') + '"></span> <a href="#" data-mp="' + c.id + '">' + esc(c.name) + '</a>' + (c.title ? ' <span class="meta">· ' + esc(c.title) + '</span>' : '') + '</li>';
    }).join('') + '</ul>');
    html += memSect('Dòng thời gian', d.events.length, d.events.length ? '<ul class="mem-tl">' + d.events.map(function (e) { return eventRow(e, false); }).join('') + '</ul>' : '<p class="muted">Chưa có lần tiếp xúc nào.</p>');
  } else {
    var o = d.org, z = d.zone;
    var inP = d.people.filter(function (x) { return x.verified; });
    var outP = d.people.filter(function (x) { return !x.verified; });
    var tasks = d.events.filter(function (e) { return e.kind === 'viec' && e.status === 'open'; });
    var touches = z.weeks.reduce(function (a, b) { return a + b; }, 0);
    html += '<a href="#" data-mdel="org:' + o.id + '">Xoá công ty này</a></div>'
      + '<div class="mz-hero"><div style="flex:1;min-width:0"><h2 style="margin:0">' + esc(o.name) + '</h2>'
      + '<div class="meta">' + esc([o.kind, o.website].filter(Boolean).join(' · ')) + (o.isZone ? ' · vùng khách lớn' : '') + '</div></div>'
      + (o.zone === 1 ? '<button class="line" data-mzone="' + o.id + ':0">★ Bỏ ghim vùng</button>'
        : o.isZone ? '<button class="line" data-mzone="' + o.id + ':-1">Bỏ khỏi vùng</button>' : '<button class="line" data-mzone="' + o.id + ':1">☆ Đặt làm vùng</button>')
      + '</div>'
      + '<div class="mz-steps">' + MEM_STEPS.slice(1).map(function (s, i) { return '<div class="' + (i + 1 <= z.stageRank ? 'on' : '') + (i + 1 === z.stageRank ? ' cur' : '') + '"><i></i><span>' + s + '</span></div>'; }).join('') + '</div>'
      + '<div class="kpis"><div class="kpi"><div class="v">' + inP.length + '</div><div class="l">người có quan hệ</div></div>'
      + '<div class="kpi"><div class="v">' + outP.length + '</div><div class="l">đã chạm, chưa phản hồi</div></div>'
      + '<div class="kpi"><div class="v">' + tasks.length + '</div><div class="l">việc mở</div></div>'
      + '<div class="kpi"><div class="v">' + touches + '</div><div class="l">lần chạm 8 tuần</div>' + spark(z.weeks) + '</div></div>'
      + (o.note ? '<div class="post mem-note">' + esc(o.note) + '</div>' : '')
      + '<div class="mz-cols">'
      + memSect('Có quan hệ', inP.length, inP.length ? inP.map(function (x) { return personRow(x); }).join('') : '<p class="muted">Chưa ai ở đây phản hồi.</p>')
      + memSect('Đã chạm, chờ phản hồi', outP.length, outP.length ? outP.map(function (x) { return personRow(x, pinButtons(x)); }).join('') : '<p class="muted">Không còn ai đang chờ.</p>')
      + '</div>'
      + (tasks.length ? memSect('Việc mở', tasks.length, '<ul class="mem-tl">' + tasks.map(function (e) { return eventRow(e, true); }).join('') + '</ul>') : '')
      + memSect('Dòng thời gian', d.events.length, d.events.length ? '<ul class="mem-tl">' + d.events.filter(function (e) { return e.kind !== 'viec'; }).map(function (e) { return eventRow(e, true); }).join('') + '</ul>' : '<p class="muted">Chưa có gì.</p>')
      + '<details class="mem-edit"><summary>Sửa thông tin công ty</summary><div class="mem-form" data-mform="org:' + o.id + '">' + memField('Tên', 'name', o.name) + memField('Loại (brand/agency/doi_tac…)', 'kind', o.kind)
      + memField('Website', 'website', o.website) + memField('Ghi chú', 'note', o.note, true) + '</div>'
      + '<div class="row" style="margin-top:8px"><button class="solid" data-msave="org:' + o.id + '">Lưu</button></div></details>';
  }
  return html + '</div>';
}
var MEM_GROUPS = [['khach', 'Khách hàng'], ['lead', 'Đang trao đổi'], ['doi_tac', 'Đối tác'], ['', 'Khác'], ['noi_bo', 'Nội bộ']];
function peopleGroups(list) {
  return MEM_GROUPS.map(function (g) {
    var ps = list.filter(function (p) { return g[0] ? p.relation === g[0] : ['khach', 'lead', 'doi_tac', 'noi_bo'].indexOf(p.relation) < 0; });
    return ps.length ? '<div class="mp-group"><div class="mp-gt">' + g[1] + ' <span class="meta">' + ps.length + '</span></div><div class="mp-grid">' + ps.map(function (p) { return personRow(p); }).join('') + '</div></div>' : '';
  }).join('');
}
function renderMemHome() {
  var c = mem.counts;
  var active = mem.zones.filter(function (z) { return z.verified; });
  var cold = mem.zones.filter(function (z) { return !z.verified; });
  var html = '<div class="kpis">'
    + '<div class="kpi"><div class="v">' + c.zones + '</div><div class="l">vùng khách lớn</div></div>'
    + '<div class="kpi"><div class="v">' + c.people + '</div><div class="l">người có quan hệ</div></div>'
    + '<div class="kpi"><div class="v">' + c.tasks + '</div><div class="l">việc cần làm</div></div>'
    + '<div class="kpi mem-go" data-mt="pending"><div class="v">' + c.pending + '</div><div class="l">trong Hộp chờ →</div></div></div>';
  if (mem.tasks.length) html += memSect('Việc cần làm', mem.tasks.length, '<ul class="mem-tl">' + mem.tasks.map(function (e) { return eventRow(e, true); }).join('') + '</ul>');
  html += memSect('Khách lớn đang làm việc', active.length, active.length ? '<div class="mz-grid">' + active.map(zoneCard).join('') + '</div>' : '<p class="muted">Chưa có.</p>');
  if (cold.length) html += memSect('Khách lớn đang phủ', cold.length, '<p class="muted" style="margin:-4px 0 10px">Đã chạm nhiều người nhưng chưa ai phản hồi. Ai trả lời sẽ tự chuyển lên nhóm trên.</p><div class="mz-grid">' + cold.map(zoneCard).join('') + '</div>');
  html += memSect('Người có quan hệ', mem.people.length, peopleGroups(mem.people));
  return html;
}
function renderMemPending() {
  var groups = {}, order = ['linkedin', 'email', 'zalo', 'khac', 'bo'];
  mem.pending.forEach(function (p) { (groups[p.why] = groups[p.why] || []).push(p); });
  var html = '<p class="muted" style="margin:0 0 12px">Vẫn lưu trên máy, chỉ không hiện ở bộ nhớ chính. Ai trả lời, được gặp / gọi, hay lên bước "quan tâm" sẽ tự chuyển lên. '
    + (mem.counts.pending_tasks ? mem.counts.pending_tasks + ' việc follow-up của những người này cũng được giấu đi.' : '') + '</p>';
  html += order.filter(function (k) { return groups[k]; }).map(function (k, i) {
    return '<details class="mem-proj"' + (i === 0 && k !== 'bo' ? '' : '') + '><summary><b>' + esc(MEM_WHY[k]) + '</b> <span class="meta">· ' + groups[k].length + ' người</span></summary>'
      + '<div class="mp-grid one">' + groups[k].map(function (p) { return personRow(p, pinButtons(p)); }).join('') + '</div></details>';
  }).join('');
  return html;
}
function renderMemSearch() {
  var html = '';
  if (mem.zones.length) html += memSect('Công ty', mem.zones.length, '<div class="mz-grid">' + mem.zones.map(zoneCard).join('') + '</div>');
  html += memSect('Người', mem.people.length, mem.people.length ? '<div class="mp-grid">' + mem.people.map(function (p) { return personRow(p); }).join('') + '</div>' : '<p class="muted">Không ai khớp.</p>');
  if (mem.events.length) html += memSect('Tiếp xúc', mem.events.length, '<ul class="mem-tl">' + mem.events.map(function (e) { return eventRow(e, true); }).join('') + '</ul>');
  return html;
}
function renderMemory() {
  if (!mem) return;
  var c = mem.counts || {};
  var searching = !!$('mem-q').value.trim();
  $('mem-sub').textContent = c.people + ' người có quan hệ · ' + c.zones + ' vùng khách lớn · ' + c.pending + ' trong Hộp chờ · lưu trên máy này'
    + (mem.exportDir ? ' · in ra ' + mem.exportDir : '');
  var tabs = [['home', 'Tổng quan'], ['timeline', 'Dòng thời gian'], ['pending', 'Hộp chờ (' + c.pending + ')'], ['claude', 'Claude nhớ gì']];
  $('mem-tabs').innerHTML = searching && memTab !== 'claude' ? '<span class="muted">Kết quả tìm khắp bộ nhớ, kể cả Hộp chờ</span>' : tabs.map(function (t) {
    return '<button data-mt="' + t[0] + '" class="' + (memTab === t[0] ? 'on' : '') + '">' + t[1] + '</button>';
  }).join('');
  if (memDetail) { $('mem-list').innerHTML = renderMemDetail(); return; }
  var html = '';
  if (searching && memTab !== 'claude') html = renderMemSearch();
  else if (memTab === 'home') html = renderMemHome();
  else if (memTab === 'timeline') html = mem.events.length ? '<p class="muted" style="margin:0 0 12px">Chỉ những lần tiếp xúc với người có quan hệ. Lời mời LinkedIn chưa phản hồi xem ở Hộp chờ hoặc trong vùng của từng công ty.</p><ul class="mem-tl">' + mem.events.map(function (e) { return eventRow(e, true); }).join('') + '</ul>' : '<div class="hunt-empty">Chưa có sự kiện nào.</div>';
  else if (memTab === 'pending') html = renderMemPending();
  else if (memClaude) {
    var byProj = {}, order = [];
    var term = $('mem-q').value.trim().toLowerCase();
    memClaude.files.forEach(function (f) {
      if (term && (f.name + ' ' + f.description + ' ' + f.body + ' ' + f.project).toLowerCase().indexOf(term) < 0) return;
      if (!byProj[f.project]) { byProj[f.project] = []; order.push(f.project); }
      byProj[f.project].push(f);
    });
    html = '<p class="muted" style="margin:0 0 12px">Đọc thẳng từ ' + esc(memClaude.dir) + ' (mỗi dự án một thư mục memory/). Đây là những gì Claude Code tự nhớ giữa các phiên, dự án sửa gần nhất lên trước.</p>'
      + (order.length ? order.map(function (pj) {
        return '<details class="mem-proj"' + (pj === order[0] ? ' open' : '') + '><summary><b>' + esc(pj) + '</b> <span class="meta">· ' + byProj[pj].length + ' ghi nhớ</span></summary>' + byProj[pj].map(claudeCard).join('') + '</details>';
      }).join('') : '<div class="hunt-empty">Không có ghi nhớ nào khớp.</div>');
  }
  else html = '<div class="hunt-empty">Đang đọc…</div>';
  $('mem-list').innerHTML = html;
}
async function openMem(kind, id) {
  var r = await api('/api/memory/' + kind + '/' + id);
  if (!r.ok) { alert(r.error || 'Lỗi ' + r._status); return; }
  memDetail = r; renderMemory(); $('memory-view').scrollTop = 0;
}
function showMemory() {
  view = 'memory';
  $('memory-view').hidden = false;
  $('wa-view').hidden = true; $('b-wa').classList.remove('active');
  $('calls-view').hidden = true; $('b-calls').classList.remove('active');
  $('funnel-view').hidden = true; $('b-funnel').classList.remove('active');
  $('mkt-view').hidden = true; $('b-mkt').classList.remove('active');
  if ($('mail-view')) { $('mail-view').hidden = true; $('b-mail').classList.remove('active'); $('b-cal').classList.remove('active'); }
  $('hunt-view').hidden = true; $('b-hunt').classList.remove('active');
  $('overview').hidden = true;
  $('projects-view').hidden = true; $('b-projects').classList.remove('active');
  $('chat-head').hidden = true; $('msgs').hidden = true; $('composer').hidden = true; $('readonly').hidden = true;
  $('b-memory').classList.add('active');
  $('b-overview').classList.remove('active');
  $('app').classList.add('in-chat', 'ov-mode');
  history.replaceState(null, '', '#memory');
  refreshMemory();
}
$('b-memory').onclick = function () { if (view === 'memory') showChat(); else showMemory(); };
$('mem-q').oninput = function () { clearTimeout(memTimer); memDetail = null; memTimer = setTimeout(refreshMemory, 300); };
async function saveQuickNote() {
  var text = $('mem-note').value.trim();
  if (!text) return;
  var b = $('b-mem-note');
  b.disabled = true; b.textContent = 'Đang ghi…';
  $('mem-note-res').textContent = '';
  var r = await api('/api/memory/note', 'POST', { text: text });
  b.disabled = false; b.textContent = 'Ghi';
  if (!r.ok) { $('mem-note-res').textContent = 'Chưa ghi được: ' + (r.error || r._status); return; }
  $('mem-note').value = '';
  $('mem-note-res').textContent = '✓ ' + r.reply;
  memDetail = null; refreshMemory();
}
$('b-mem-note').onclick = saveQuickNote;
$('mem-note').onkeydown = function (e) { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); saveQuickNote(); } };
$('memory-view').onclick = async function (e) {
  var t = e.target.closest('[data-mpin],[data-mzone],[data-mt],[data-mp],[data-mo],[data-mback],[data-mdel],[data-msave],#b-mem-import,#b-mem-refresh');
  if (!t) return;
  if (t.tagName === 'A') e.preventDefault();
  if (t.hasAttribute('data-mpin') || t.hasAttribute('data-mzone')) {
    var isPin = t.hasAttribute('data-mpin');
    var pv = t.getAttribute(isPin ? 'data-mpin' : 'data-mzone').split(':');
    var body = isPin ? { pin: Number(pv[1]) } : { zone: Number(pv[1]) };
    t.disabled = true;
    var pr = await api('/api/memory/' + (isPin ? 'person' : 'org') + '/' + pv[0], 'POST', body);
    if (!pr.ok) { t.disabled = false; alert('Không lưu được'); return; }
    if (memDetail) { var dk = memDetail.person ? 'person' : 'org'; await openMem(dk, (memDetail.person || memDetail.org).id); }
    refreshMemory(); return;
  }
  if (t.hasAttribute('data-mt')) {
    memTab = t.getAttribute('data-mt'); memDetail = null;
    if (memTab === 'claude') await loadClaudeMemory();
    renderMemory(); return;
  }
  if (t.hasAttribute('data-mp')) { openMem('person', t.getAttribute('data-mp')); return; }
  if (t.hasAttribute('data-mo')) { openMem('org', t.getAttribute('data-mo')); return; }
  if (t.hasAttribute('data-mback')) { memDetail = null; refreshMemory(); return; }
  if (t.hasAttribute('data-mdel')) {
    var parts = t.getAttribute('data-mdel').split(':');
    var what = { person: 'người này cùng toàn bộ dòng thời gian', org: 'công ty này (người thuộc công ty vẫn giữ)', event: 'mục này' }[parts[0]];
    if (!confirm('Xoá ' + what + ' khỏi bộ nhớ?')) return;
    await api('/api/memory/' + parts[0] + '/' + parts[1], 'DELETE');
    if (parts[0] !== 'event') memDetail = null;
    else if (memDetail) { var k = memDetail.person ? 'person' : 'org'; await openMem(k, (memDetail.person || memDetail.org).id); }
    refreshMemory(); return;
  }
  if (t.hasAttribute('data-msave')) {
    var key = t.getAttribute('data-msave'), patch = {};
    var form = document.querySelector('[data-mform="' + key + '"]');
    form.querySelectorAll('[data-k]').forEach(function (el) { patch[el.getAttribute('data-k')] = el.value; });
    var sp = key.split(':');
    t.disabled = true;
    var r = await api('/api/memory/' + sp[0] + '/' + sp[1], 'POST', patch);
    t.disabled = false;
    if (!r.ok) { alert('Không lưu được'); return; }
    await openMem(sp[0], sp[1]); return;
  }
  if (t.id === 'b-mem-import') {
    t.disabled = true; t.textContent = 'Đang nạp…';
    var ir = await api('/api/memory/import-app', 'POST');
    t.disabled = false; t.textContent = 'Nạp từ app';
    alert(ir.ok ? 'Đã nạp ' + ir.people + ' người, ' + ir.orgs + ' công ty, ' + ir.events + ' sự kiện.' : 'Lỗi: ' + (ir.error || ir._status));
    refreshMemory(); return;
  }
  if (t.id === 'b-mem-refresh') { memClaude = null; if (memTab === 'claude') await loadClaudeMemory(); refreshMemory(); }
};
$('memory-view').onchange = async function (e) {
  var cb = e.target;
  if (!cb.hasAttribute || !cb.hasAttribute('data-me')) return;
  await api('/api/memory/event/' + cb.getAttribute('data-me'), 'POST', { status: cb.checked ? 'done' : 'open' });
  refreshMemory();
};

// ── Phễu: người anh tự tiếp cận, 7 bước ──
var fn = null;
function showFunnel() {
  hideMemory();
  view = 'funnel';
  $('funnel-view').hidden = false;
  if ($('mail-view')) { $('mail-view').hidden = true; $('b-mail').classList.remove('active'); $('b-cal').classList.remove('active'); }
  $('hunt-view').hidden = true; $('b-hunt').classList.remove('active');
  $('overview').hidden = true;
  $('projects-view').hidden = true; $('b-projects').classList.remove('active');
  $('chat-head').hidden = true; $('msgs').hidden = true; $('composer').hidden = true; $('readonly').hidden = true;
  $('b-funnel').classList.add('active');
  $('b-overview').classList.remove('active');
  $('app').classList.add('in-chat', 'ov-mode');
  history.replaceState(null, '', '#phieu');
  refreshFunnel();
}
async function refreshFunnel() {
  var r = await api('/api/funnel');
  if (!r.ok) { $('fn-board').innerHTML = '<div class="hunt-empty">Không tải được: ' + esc(r.error || r._status) + '</div>'; return; }
  fn = r;
  renderFunnel();
  refreshFnDays();
}
function fnStat(n, label) { return '<div class="fn-stat"><b>' + n + '</b><span>' + label + '</span></div>'; }
function renderFunnel() {
  var st = fn.stats;
  $('fn-sub').textContent = st.total + ' người anh tự tiếp cận (lời mời LinkedIn từ tài khoản anh, người gắn sao trên Zalo, người anh tự đặt bước). Lead CRM của cả đội không tính.';
  var a = fn.activity;
  if (a) {
    var ml = a.mail, li = a.linkedin, zl = a.zalo, mt = a.meet || { calls: 0, meets: 0, booked: 0 };
    function k(n, l) { return '<div class="k"><b>' + n + '</b><span>' + l + '</span></div>'; }
    $('fn-today').innerHTML =
      '<div class="main"><h4>Gọi · Gặp — chỉ số chính</h4>' +
        k(mt.calls, 'cuộc gọi hôm nay') + k(mt.meets, 'buổi gặp hôm nay') + k(mt.booked, 'lịch hẹn mới chốt') +
        k(st.callsWeek + st.meetsWeek, 'gọi + gặp 7 ngày (' + st.callsWeek + ' gọi · ' + st.meetsWeek + ' gặp)') +
        k(st.bookedWeek, 'hẹn chốt 7 ngày') + '</div>' +
      '<div><h4>Email hôm nay</h4><b>' + ml.sent + '</b> người nhận email' +
        '<p>' + ml.replies.length + ' trả lời' + (ml.replies.length ? ': ' + esc(ml.replies.join(', ')) : '') +
        (ml.autoReplies ? ' · ' + ml.autoReplies + ' trả lời tự động' : '') + '</p>' +
        (ml.bounced ? '<p class="warn">' + ml.bounced + ' thư bị trả về — xem trong Mail</p>' : '') + '</div>' +
      '<div><h4>LinkedIn hôm nay</h4><b>' + li.invites + '</b> lời mời gửi' +
        '<p>' + li.accepted + ' người nhận lời · ' + li.messages + ' tin nhắn</p>' +
        ((li.draft || li.approved) ? '<p class="warn">' + (li.draft ? li.draft + ' nháp chờ anh duyệt' : '') + (li.draft && li.approved ? ' · ' : '') + (li.approved ? li.approved + ' đã duyệt chưa gửi' : '') + '</p>' : '') + '</div>' +
      '<div><h4>Zalo hôm nay</h4><b>' + zl.msgs + '</b> tin gửi đi' +
        '<p>' + zl.chats + ' cuộc trò chuyện · ' + zl.friendReq + ' lời mời kết bạn · ' + zl.friendOk + ' đồng ý</p></div>';
  }
  $('fn-stats').innerHTML =
    fnStat(st.invitesToday + '/' + st.inviteDailyCap, 'Lời mời hôm nay') +
    fnStat(st.invitesWeek, 'Lời mời 7 ngày') +
    fnStat(st.accepted + '/' + st.invited, 'Đã nhận lời mời') +
    fnStat(st.staleInvites, 'Mời quá 2 tuần chưa nhận');
  $('fn-need').innerHTML = '<h3>Anh cần gọi/gặp</h3>' + (fn.need.length
    ? fn.need.map(function (x) {
        return '<div class="fn-call"><div class="who">' + esc(x.name) + (x.org ? ' · <span class="muted">' + esc(x.org) + '</span>' : '') +
          (x.threadKey ? ' · <a href="#t=' + esc(x.threadKey) + '" data-fnt="' + esc(x.threadKey) + '">mở chat</a>' : '') +
          '</div><div class="why">' + esc(x.why) + '</div></div>';
      }).join('')
    : '<div class="muted">Hôm nay chưa có ai cần anh gọi hay gặp. Phần tiếp cận để mình lo.</div>');
  var opts = fn.stages;
  $('fn-board').innerHTML = fn.columns.map(function (c, ci) {
    return '<div class="fn-col"><h4><span>' + esc(c.label) + '</span><span>' + c.people.length + '</span></h4>' +
      c.people.map(function (p) {
        return '<div class="fn-card"><div class="n">' + (p.linkedin ? '<a href="' + esc(p.linkedin) + '" target="_blank" rel="noopener">' + esc(p.name) + '</a>' : esc(p.name)) + '</div>' +
          '<div class="o">' + esc([p.title, p.org].filter(Boolean).join(' · ')) + '</div>' +
          (p.lastTitle ? '<div class="l">' + esc(p.lastTitle) + (p.quietDays != null ? ' · ' + (p.quietDays === 0 ? 'hôm nay' : p.quietDays + ' ngày trước') : '') + '</div>' : '') +
          '<select data-fns="' + p.id + '">' + opts.map(function (o, oi) { return '<option value="' + o.key + '"' + (oi === ci ? ' selected' : '') + '>' + esc(o.label) + '</option>'; }).join('') + '</select>' +
          '</div>';
      }).join('') + '</div>';
  }).join('');
}
$('b-funnel').onclick = function () { if (view === 'funnel') showChat(); else showFunnel(); };
$('b-fn-refresh').onclick = refreshFunnel;
var fnDaysN = 14;
$('fn-days-n').onclick = function (e) {
  var b = e.target.closest('button[data-n]'); if (!b) return;
  fnDaysN = +b.dataset.n;
  [].forEach.call($('fn-days-n').children, function (x) { x.classList.toggle('on', x === b); });
  refreshFnDays();
};
async function refreshFnDays() {
  var r = await api('/api/funnel/days?n=' + fnDaysN);
  if (!r.ok) { $('fn-days').innerHTML = '<div class="hunt-empty">Không tải được: ' + esc(r.error || r._status) + '</div>'; return; }
  // Cột: [khóa, nhãn, nhóm]. Ô có thanh nền dài theo số lớn nhất của cột trong khoảng đang xem.
  var cols = [
    ['calls', 'Gọi', 'Gọi · Gặp'], ['meets', 'Gặp', 'Gọi · Gặp'], ['booked', 'Hẹn chốt', 'Gọi · Gặp'],
    ['mail_sent', 'Gửi', 'Email'], ['mail_replies', 'Trả lời', 'Email'], ['mail_auto', 'Tự động', 'Email'], ['mail_bounced', 'Trả về', 'Email'],
    ['li_invite', 'Mời', 'LinkedIn'], ['li_accept', 'Nhận lời', 'LinkedIn'], ['li_msg', 'Tin', 'LinkedIn'],
    ['zalo_msgs', 'Tin gửi', 'Zalo'], ['zalo_chats', 'Hội thoại', 'Zalo'], ['zalo_friend', 'Kết bạn', 'Zalo'], ['zalo_accept', 'Đồng ý', 'Zalo']
  ];
  var max = {}, sum = {};
  cols.forEach(function (c) {
    max[c[0]] = Math.max.apply(null, r.days.map(function (d) { return +d[c[0]] || 0; }).concat([1]));
    sum[c[0]] = r.days.reduce(function (t, d) { return t + (+d[c[0]] || 0); }, 0);
  });
  var groups = [['Gọi · Gặp', 3], ['Email', 4], ['LinkedIn', 3], ['Zalo', 4]];
  var wd = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  var KEY = { calls: 1, meets: 1, booked: 1 };
  function cell(d, k) {
    var v = d[k];
    // Số trả lời/trả về chỉ có từ ngày app bắt đầu chụp lại (09/10/2026); trước đó để trống.
    if (v === null || v === undefined) return '<td class="zero">–</td>';
    v = +v;
    var w = Math.round(v / max[k] * 100);
    return '<td class="cell' + (KEY[k] ? ' key' : '') + (v ? '' : ' zero') + (k === 'mail_bounced' && v ? ' warn' : '') + '"' +
      (k === 'mail_replies' && d.reply_names && d.reply_names.length ? ' title="' + esc(d.reply_names.join(', ')) + '"' : '') + '>' +
      (v ? '<i style="width:' + w + '%"></i>' : '') + '<span>' + v + '</span></td>';
  }
  $('fn-days').innerHTML = '<table><thead><tr><th></th>' +
    groups.map(function (g, i) { return '<th class="grp' + (i ? '' : ' key') + '" colspan="' + g[1] + '">' + g[0] + '</th>'; }).join('') + '</tr><tr><th>Ngày</th>' +
    cols.map(function (c) { return '<th' + (KEY[c[0]] ? ' class="key"' : '') + '>' + c[1] + '</th>'; }).join('') + '</tr></thead><tbody>' +
    '<tr class="sum"><td>Tổng ' + r.days.length + ' ngày</td>' + cols.map(function (c) { return '<td' + (KEY[c[0]] ? ' class="key"' : '') + '>' + sum[c[0]] + '</td>'; }).join('') + '</tr>' +
    r.days.map(function (d) {
      var dt = new Date(d.day + 'T00:00:00'), dow = dt.getDay();
      return '<tr' + (dow === 0 || dow === 6 ? ' class="wkend"' : '') + '><td>' + wd[dow] + ' ' + d.day.slice(8, 10) + '/' + d.day.slice(5, 7) + '</td>' +
        cols.map(function (c) { return cell(d, c[0]); }).join('') + '</tr>';
    }).join('') + '</tbody></table>';
}
$('fn-board').onchange = async function (e) {
  var sel = e.target.closest('[data-fns]');
  if (!sel) return;
  var r = await api('/api/memory/person/' + sel.getAttribute('data-fns'), 'POST', { stage: sel.value });
  if (!r.ok) alert('Không lưu được: ' + (r.error || r._status));
  refreshFunnel();
};
$('fn-need').onclick = function (e) {
  var a = e.target.closest('[data-fnt]');
  if (!a) return;
  e.preventDefault();
  var k = a.getAttribute('data-fnt'), i = k.indexOf('/');
  openThread(Number(k.slice(0, i)), k.slice(i + 1));
};

// ── Marketing: lịch đăng bài theo ngày/kênh + tài khoản cần có cho SEO/web ──
var mk = null;
var MK_DOW = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
function showMarketing() {
  hideMemory();
  view = 'mkt';
  $('mkt-view').hidden = false;
  if ($('mail-view')) { $('mail-view').hidden = true; $('b-mail').classList.remove('active'); $('b-cal').classList.remove('active'); }
  $('hunt-view').hidden = true; $('b-hunt').classList.remove('active');
  $('overview').hidden = true;
  $('projects-view').hidden = true; $('b-projects').classList.remove('active');
  $('chat-head').hidden = true; $('msgs').hidden = true; $('composer').hidden = true; $('readonly').hidden = true;
  $('b-mkt').classList.add('active');
  $('b-overview').classList.remove('active');
  $('app').classList.add('in-chat', 'ov-mode');
  history.replaceState(null, '', '#mkt');
  refreshMarketing();
}
async function refreshMarketing() {
  var r = await api('/api/marketing');
  if (!r.ok) { $('mk-posts').innerHTML = '<div class="hunt-empty">Không tải được: ' + esc(r.error || r._status) + '</div>'; return; }
  mk = r;
  mkBadge();
  if (view === 'mkt') renderMarketing();
}
function mkBadge() {
  var st = mk.stats;
  $('b-mkt').title = 'Marketing' + (st.next7 ? ': ' + st.next7 + ' bài trong 7 ngày tới' : '') + (st.overdue ? ', ' + st.overdue + ' bài trễ' : '');
  $('mkt-late').hidden = !st.overdue;
  $('mkt-late').textContent = st.overdue;
}
function mkDay(iso) { var d = new Date(iso + 'T00:00:00'); return MK_DOW[d.getDay()] + ' ' + String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0'); }
function mkWeek(iso) { var d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function mkSel(attr, id, opts, cur) {
  return '<select ' + attr + '="' + id + '">' + opts.map(function (o) { return '<option value="' + o.key + '"' + (o.key === cur ? ' selected' : '') + '>' + esc(o.label) + '</option>'; }).join('') + '</select>';
}
function renderMarketing() {
  var st = mk.stats, today = mk.today;
  $('mk-sub').textContent = 'Lịch theo Master plan content T10/2026. Bài nào cũng qua skill tryoh-content, anh duyệt rồi mới đăng; Claude đánh dấu Đã đăng kèm link.';
  $('mk-stats').innerHTML =
    fnStat(st.next7, 'Bài trong 7 ngày tới') +
    fnStat(st.overdue, 'Quá ngày chưa đăng') +
    fnStat(st.posted, 'Đã đăng') +
    fnStat(st.accountsDone + '/' + st.accountsTotal, 'Tài khoản đã xong');
  var html = '', wk = '';
  mk.posts.forEach(function (p) {
    var w = mkWeek(p.day);
    if (w !== wk) { wk = w; html += '<div class="mk-week">Tuần từ ' + mkDay(w) + (mkWeek(today) === w ? ' · tuần này' : '') + '</div>'; }
    var cls = p.status === 'da_dang' ? 'done' : (p.status !== 'bo' && p.day < today ? 'late' : '');
    if (p.day === today) cls += ' today';
    var sub = [p.voice, p.line ? 'tuyến ' + p.line : '', p.cta ? 'CTA: ' + p.cta : ''].filter(Boolean).join(' · ');
    html += '<div class="mk-row ' + cls + '">' +
      '<div class="mk-d">' + mkDay(p.day) + '</div>' +
      '<div class="mk-c"><span class="mk-ch">' + esc(mk.channels[p.channel] || p.channel) + '</span></div>' +
      '<div class="mk-t"><b>' + (p.url ? '<a href="' + esc(p.url) + '" target="_blank" rel="noopener">' + esc(p.topic) + '</a>' : esc(p.topic)) + '</b>' +
        '<div class="s">' + esc(sub) + (p.note ? ' · ' + esc(p.note) : '') + '</div></div>' +
      mkSel('data-mkp', p.id, mk.postStatus, p.status) +
      '</div>';
  });
  $('mk-posts').innerHTML = html || '<div class="muted">Chưa có bài nào trong lịch.</div>';
  $('mk-rhythm').innerHTML = mk.rhythm.map(function (r) { return '<div><b>' + esc(r.day) + ' · ' + esc(r.channel) + '</b><span>' + esc(r.line) + '</span></div>'; }).join('');
  var g = '', cur = '';
  mk.accounts.forEach(function (a) {
    if (a.grp !== cur) { cur = a.grp; g += '<div class="mk-week">' + esc(mk.groups[a.grp] || a.grp) + '</div>'; }
    g += '<div class="mk-acc ' + a.status + '"><div><div class="n">' + (a.url ? '<a href="' + esc(a.url) + '" target="_blank" rel="noopener">' + esc(a.name) + '</a>' : esc(a.name)) + '</div>' +
      '<div class="s">' + esc(a.purpose) + (a.who ? ' · Ai làm: ' + esc(a.who) : '') + '</div>' +
      (a.note ? '<div class="s">' + esc(a.note) + '</div>' : '') + '</div>' +
      mkSel('data-mka', a.id, mk.accStatus, a.status) + '</div>';
  });
  $('mk-accs').innerHTML = g;
}
$('b-mkt').onclick = function () { if (view === 'mkt') showChat(); else showMarketing(); };
$('b-mk-refresh').onclick = refreshMarketing;
$('mkt-view').onchange = async function (e) {
  var s = e.target.closest('[data-mkp],[data-mka]');
  if (!s) return;
  var isPost = s.hasAttribute('data-mkp');
  var r = await api('/api/marketing/' + (isPost ? 'post/' + s.getAttribute('data-mkp') : 'account/' + s.getAttribute('data-mka')), 'POST', { status: s.value });
  if (!r.ok) alert('Không lưu được: ' + (r.error || r._status));
  refreshMarketing();
};
api('/api/marketing').then(function (r) { if (r.ok) { mk = r; mkBadge(); } });

// ── Facebook / LinkedIn: lượt chạy theo giờ hoặc bấm tay, hàng chờ duyệt (social.ts) ──
var so = null, soCh = 'fb', soOppF = 'new', soOpen = {};
var SO_OK = { agency_tuyen: 'Agency tuyển người', brand_tim: 'Brand tìm agency', ncc_tim: 'Tìm nhà cung cấp', su_kien: 'Sự kiện sắp tới', tuyen_pg: 'Tuyển PG', khac: 'Khác' };
var SO_OF = [['new', 'Chưa xem'], ['hunt', 'Hunt'], ['later', 'Để sau'], ['skip', 'Đã bỏ']];
var SO_NAME = { fb: 'Facebook', li: 'LinkedIn' };
var SO_KIND = { comment: 'Bình luận', invite: 'Lời mời', message: 'Tin nhắn', ghi_chu: 'Ghi chú' };
var SO_ST = { running: 'Đang chạy', ok: 'Xong', error: 'Lỗi', retry: 'Chờ Chrome', stopped: 'Anh dừng' };
function showSocial(ch) {
  hideMemory();
  soCh = ch; so = null;
  view = 'social';
  $('social-view').hidden = false;
  if ($('mail-view')) { $('mail-view').hidden = true; $('b-mail').classList.remove('active'); $('b-cal').classList.remove('active'); }
  $('hunt-view').hidden = true; $('b-hunt').classList.remove('active');
  $('overview').hidden = true;
  $('projects-view').hidden = true; $('b-projects').classList.remove('active');
  $('chat-head').hidden = true; $('msgs').hidden = true; $('composer').hidden = true; $('readonly').hidden = true;
  $('b-' + ch).classList.add('active');
  $('b-overview').classList.remove('active');
  $('app').classList.add('in-chat', 'ov-mode');
  history.replaceState(null, '', '#' + ch);
  $('so-title').textContent = SO_NAME[ch];
  $('so-queue').innerHTML = $('so-done').innerHTML = $('so-runs').innerHTML = $('so-stats').innerHTML = '';
  refreshSocial();
}
async function refreshSocial() {
  var ch = soCh;
  var r = await api('/api/social/' + ch);
  if (ch !== soCh) return;
  if (!r.ok) { $('so-sub').textContent = 'Không tải được: ' + (r.error || r._status); return; }
  so = r;
  soBadge(ch, r);
  if (view === 'social') renderSocial();
}
function soBadge(ch, r) {
  var d = r.actions.filter(function (a) { return a.status === 'draft'; }).length;
  var o = (r.opps || []).filter(function (x) { return x.status === 'new'; }).length;
  var rep = ch === 'li' ? ((r.today || {}).replies || 0) : 0;
  var n = d + o + rep;
  $(ch + '-drafts').hidden = !n;
  $(ch + '-drafts').textContent = n;
  $(ch + '-sum').innerHTML = '<span class="conn-dot ' + soTone(r) + '"></span>' + SO_NAME[ch];
  $('b-' + ch).title = SO_NAME[ch] + (r.running ? ' · đang chạy' : ' · không chạy') +
    (o ? ' · ' + o + ' cơ hội chưa xem' : '') + (d ? ' · ' + d + ' nháp chờ duyệt' : '') + (rep ? ' · ' + rep + ' trả lời hôm nay' : '');
}
function soAgo(iso) { var s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000)); return s < 60 ? s + ' giây trước' : Math.round(s / 60) + ' phút trước'; }
function soTone(r) {
  if (!r.running) return 'bad';
  var l = r.running.last;
  return l && Date.now() - new Date(l.at).getTime() > 5 * 60000 ? 'warn' : 'on';
}
function soTime(iso) { if (!iso) return ''; var d = new Date(iso); return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
function soStats(s, ch) {
  var p = [];
  if (s.pages) p.push(s.pages + ' trang');
  if (ch === 'fb') {
    if (s.postsRead) p.push(s.postsRead + ' bài đọc');
    if (s.postsKept) p.push(s.postsKept + ' bài giữ (' + (s.postsNew || 0) + ' mới)');
    if (s.comment) p.push(s.comment + ' bình luận');
  } else {
    if (s.invite) p.push(s.invite + ' lời mời');
    if (s.message) p.push(s.message + ' tin nhắn');
    if (s.accepted) p.push(s.accepted + ' nhận lời mời');
    if (s.replies) p.push(s.replies + ' trả lời');
  }
  if (s.drafts) p.push(s.drafts + ' nháp mới');
  if (s.lessons) p.push('học ' + s.lessons + ' điều');
  return p.join(' · ');
}
function soGroupLabel(u) { return 'nhóm ' + (u.split('/groups/')[1] || u).split('/')[0]; }
function soPlanHtml(pl) {
  if (!pl || !pl.groups) return '';
  return '<details><summary>Nhóm & từ khoá' + (pl.est ? ' (ước tính)' : '') + '</summary>' + pl.groups.map(function (g) {
    return '<div>' + esc(g.name || soGroupLabel(g.url)) + ': ' + esc(g.words.join(', ')) + '</div>';
  }).join('') + ((pl.farm || []).length ? '<div class="muted">Đọc bình luận: ' + pl.farm.map(function (f) { return esc(f.by || '') + ' "' + esc((f.head || '').slice(0, 40)) + '…"'; }).join(' · ') + '</div>' : '') + '</details>';
}
function renderSocial() {
  var r = so, ch = soCh, t = r.today || {}, w = r.week || {};
  var last = r.runs[0];
  $('so-sub').textContent = (r.auto ? 'Tự chạy mỗi ngày từ ' + r.hour + 'h (tới ' + r.lastHour + 'h nếu Chrome chưa mở)' : 'Tự chạy đang TẮT, chỉ chạy khi anh bấm') +
    ' · Lượt gần nhất: ' + (last ? soTime(last.started_at) + ' (' + (SO_ST[last.status] || last.status) + ')' : 'chưa có') +
    ' · Dùng Chrome hằng ngày của anh, cần mở Chrome và tiện ích Claude.';
  $('b-so-auto').innerHTML = r.auto ? '⏸&nbsp; Tạm dừng' : '▶&nbsp; Tiếp tục tự chạy';
  $('b-so-auto').title = r.auto ? 'Tắt tự chạy' + (r.running ? ' và dừng ngay lượt đang chạy' : '') + '. Bấm lại để chạy tiếp.' : 'Đang tạm dừng: không tự chạy. Bấm để bật lại tự chạy theo giờ.';
  $('b-so-auto').className = r.auto ? 'line' : 'line so-paused';
  $('b-so-run').disabled = !!r.busy;
  $('b-so-run').innerHTML = r.running ? 'Đang chạy…' : r.busy ? SO_NAME[r.busy] + ' đang chạy' : '▶&nbsp; Chạy ngay';
  $('so-plan').innerHTML = r.plan ? soPlan(r.plan, r) : '';
  var invDrafts = ch === 'li' ? r.actions.filter(function (a) { return a.status === 'draft' && a.kind === 'invite'; }).length : 0;
  $('so-q-bulk').innerHTML = invDrafts ? '<div class="row" style="margin:6px 0 4px"><button class="solid" id="b-so-all">Duyệt cả ' + invDrafts + ' lời mời</button><span class="muted" style="font-size:12px">Đọc qua trước; người nào không hợp thì bấm Bỏ ở người đó rồi mới duyệt cả.</span></div>' : '';
  var rn = r.running, tone = soTone(r), last = r.runs[0];
  $('so-running').innerHTML = rn
    ? '<div class="so-run so-live"><span class="conn-dot ' + tone + '"></span><div><b>Đang chạy</b> từ ' + soTime(rn.startedAt) + ' · ' + rn.steps + ' thao tác' +
      (rn.last ? ' · gần nhất ' + soAgo(rn.last.at) : ' · đang khởi động Chrome') +
      (tone === 'warn' ? '<br><b>Hơn 5 phút chưa có thao tác mới.</b> Kiểm tra Chrome còn mở và tiện ích Claude còn kết nối.' : '') +
      (rn.log.length ? '<ol>' + rn.log.map(function (x, i) { return '<li' + (i ? '' : ' style="color:var(--ink)"') + '>' + soTime(x.at).slice(6) + ' · ' + esc(x.text) + '</li>'; }).join('') + '</ol>' : '') +
      '<div class="muted" style="font-size:12px;margin-top:4px">Đừng đóng Chrome hay tab Claude mở ra. Thường mất 10–40 phút.</div></div></div>'
    : '<div class="so-run so-live"><span class="conn-dot' + (last && last.status === 'error' ? ' bad' : '') + '"></span><div><b>Không chạy</b>' +
      (r.busy ? ' · ' + SO_NAME[r.busy] + ' đang chạy, kênh này đợi xong mới chạy được.' : (last ? ' · lượt gần nhất ' + soTime(last.started_at) + ': ' + (SO_ST[last.status] || last.status) : '')) + '</div></div>';
  var drafts = r.actions.filter(function (a) { return a.status === 'draft'; }).length;
  var st = ch === 'fb'
    ? fnStat((r.opps || []).filter(function (o) { return o.status === 'new'; }).length, 'Cơ hội chờ anh xem') +
      fnStat((t.postsRead || 0) + ' / ' + (w.postsRead || 0), 'Bài đã đọc hôm nay / 7 ngày') +
      fnStat((t.postsKept || 0) + ' / ' + (w.postsKept || 0), 'Bài đáng chú ý hôm nay / 7 ngày') +
      fnStat(r.done.comment.today + '/' + r.caps.comment + ' · ' + r.done.comment.week, 'Bình luận hôm nay (trần) · 7 ngày') +
      fnStat((r.leads || []).filter(function (l) { return l.status === 'new'; }).length + ' · ' + (w.farmLeads || 0), 'Agency trong bình luận chờ liên hệ · thu 7 ngày') +
      fnStat(drafts, 'Nháp chờ duyệt')
    : fnStat(r.done.invite.today + '/' + r.caps.invite + ' · ' + r.done.invite.week, 'Lời mời hôm nay (trần) · 7 ngày') +
      fnStat(r.done.message.today + '/' + r.caps.message + ' · ' + r.done.message.week, 'Tin nhắn hôm nay (trần) · 7 ngày') +
      fnStat((w.accepted || 0), 'Nhận lời mời 7 ngày') +
      fnStat((w.replies || 0), 'Trả lời 7 ngày') +
      fnStat(drafts, 'Nháp chờ duyệt');
  $('so-stats').innerHTML = st;
  $('so-perf').innerHTML = soPerf(r.perf || {}, ch);
  var nOpp = (r.opps || []).filter(function (o) { return o.status === 'new'; }).length;
  var nLead = (r.leads || []).filter(function (l) { return l.status === 'new'; }).length;
  $('so-sec').hidden = ch !== 'fb';
  $('so-sec').innerHTML = ch === 'fb' ? [['opps', 'Cơ hội (' + nOpp + ' chưa xem)'], ['leads', 'Agency trong bình luận (' + nLead + ' chưa liên hệ)']].map(function (x) {
    return '<button class="' + (soSec === x[0] ? 'solid' : 'line') + '" data-sec="' + x[0] + '">' + x[1] + '</button>';
  }).join('') : '';
  $('so-opps-box').hidden = ch !== 'fb' || soSec !== 'opps';
  $('so-leads-box').hidden = ch !== 'fb' || soSec !== 'leads';
  if (ch === 'fb') renderOpps(r.opps || []);
  if (ch === 'fb') renderLeads(r.leads || []);
  var q = r.actions.filter(function (a) { return a.status === 'draft' || a.status === 'approved' || a.status === 'failed'; });
  $('so-queue').innerHTML = q.length ? q.map(function (a) {
    var link = '<a href="' + esc(a.target_url) + '" target="_blank" rel="noopener">' + esc(a.target_name || a.target_url) + '</a>';
    var head = '<div class="n"><span class="so-tag">' + esc(SO_KIND[a.kind] || a.kind) + '</span>' + link + '</div>' + (a.context ? '<div class="c">' + esc(a.context) + '</div>' : '');
    if (a.status === 'draft') return '<div class="so-card">' + head + '<textarea data-sx="' + a.id + '">' + esc(a.text) + '</textarea>' +
      '<div class="row"><button data-sa="' + a.id + '" data-st="approved">Duyệt</button><button class="line" data-sa="' + a.id + '" data-st="skipped">Bỏ</button></div></div>';
    if (a.status === 'approved') return '<div class="so-card">' + head + '<div class="t">' + esc(a.text) + '</div>' +
      '<div class="row"><span class="muted">Đã duyệt, gửi ở lượt chạy kế tiếp.</span><button class="line" data-sa="' + a.id + '" data-st="draft">Hủy duyệt</button></div></div>';
    return '<div class="so-card">' + head + '<div class="t">' + esc(a.text) + '</div>' +
      '<div class="row"><span class="bad">Không gửi được: ' + esc(a.result || '') + '</span><button class="line" data-sa="' + a.id + '" data-st="approved">Thử lại</button><button class="line" data-sa="' + a.id + '" data-st="skipped">Bỏ</button></div></div>';
  }).join('') : '<div class="muted">Không có gì chờ duyệt.</div>';
  var d = r.actions.filter(function (a) { return a.status === 'done' || a.status === 'skipped'; });
  $('so-done').innerHTML = d.length ? d.map(function (a) {
    return '<div class="so-card"><div class="n"><span class="so-tag">' + esc(a.status === 'done' ? 'Đã gửi ' + soTime(a.done_at) : 'Đã bỏ') + '</span><span class="so-tag">' + esc(SO_KIND[a.kind] || a.kind) + '</span>' +
      '<a href="' + esc(a.target_url) + '" target="_blank" rel="noopener">' + esc(a.target_name || a.target_url) + '</a></div><div class="c">' + esc(a.text) + '</div></div>';
  }).join('') : '<div class="muted">Chưa gửi gì trong 7 ngày.</div>';
  var ls = r.lessons || [];
  $('so-lessons').innerHTML = ls.length ? ls.map(function (l) {
    var head = l.source === 'sua' ? 'Anh sửa ' + (SO_KIND[l.kind] || l.kind) : 'AI rút ra' + (l.hits > 1 ? ' · ' + l.hits + ' lượt xác nhận' : '');
    return '<div class="so-card"' + (l.active ? '' : ' style="opacity:.5"') + '><div class="n"><span class="so-tag">' + esc(head) + '</span><span class="so-tag">' + esc(soTime(l.seen_at)) + '</span>' + (l.active ? '' : '<span class="so-tag">đã tắt</span>') + '</div>' +
      (l.before ? '<div class="c"><s>' + esc(l.before) + '</s></div>' : '') + '<div class="c">' + esc(l.text) + '</div>' +
      '<div class="row"><button class="line" data-sl="' + l.id + '" data-on="' + (l.active ? '0' : '1') + '">' + (l.active ? 'Tắt' : 'Bật lại') + '</button></div></div>';
  }).join('') : '<div class="muted">Chưa học gì. Sau lượt chạy đầu tiên sẽ có.</div>';
  $('so-runs').innerHTML = r.runs.length ? r.runs.map(function (x) {
    return '<div class="so-log"><div>' + soTime(x.started_at) + '<br><span class="muted">' + (x.trigger === 'auto' ? 'tự chạy' : 'anh bấm') + '</span></div>' +
      '<div class="' + (x.status === 'error' ? 'bad' : '') + '">' + esc(SO_ST[x.status] || x.status) + '</div>' +
      '<div>' + esc(soStats(x.stats || {}, ch) || (x.status === 'running' ? '…' : 'không có gì')) + (x.note ? '<div class="muted">' + esc(x.note) + '</div>' : '') + soPlanHtml(x.plan) + '</div></div>';
  }).join('') : '<div class="muted">Chưa chạy lần nào.</div>';
  if (ch === 'fb') {
    // Hôm nay đã quét: gộp các lượt trong ngày theo nhóm, mỗi nhóm những từ đã tìm.
    var td = new Date().toDateString(), agg = {}, order = [], nRun = 0;
    r.runs.forEach(function (x) {
      if (!x.plan || new Date(x.started_at).toDateString() !== td) return;
      nRun++;
      (x.plan.groups || []).forEach(function (g) {
        if (!agg[g.url]) { agg[g.url] = { name: g.name, words: [] }; order.push(g.url); }
        g.words.forEach(function (w) { if (agg[g.url].words.indexOf(w) < 0) agg[g.url].words.push(w); });
      });
    });
    $('so-runs').innerHTML = '<div class="so-card"><div class="n"><b>Hôm nay đã quét</b> <span class="muted">' + nRun + ' lượt</span></div>' +
      (order.length ? order.map(function (u) {
        var g = agg[u];
        return '<div class="c"><a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(g.name || soGroupLabel(u)) + '</a> — trang bài mới nhất + tìm: ' + esc(g.words.join(', ') || '(không)') + '</div>';
      }).join('') : '<div class="c muted">Hôm nay chưa có lượt nào.</div>') + '</div>' + $('so-runs').innerHTML;
  }
  $('so-cfg').innerHTML = ch === 'fb'
    ? 'Group đang đọc (config/nhom-facebook.txt): ' + (r.groups.length ? r.groups.map(esc).join(' · ') : 'chưa có') + '<br>Mỗi lượt, mỗi group: đọc trang bài mới nhất + tìm 3 từ lấy xoay vòng từ kho (facebook_tim trong tu-khoa.json; từ riêng của group ghi sau dấu | trong nhom-facebook.txt): ' + r.words.map(esc).join(', ') + '<br>Bài tìm được nằm ở mục Cơ hội phía trên, chờ anh đọc và quyết. Hai lượt cách nhau ít nhất ' + r.minGapMin + ' phút.'
    : 'Lời mời đếm chung với tab Phễu (cả lời mời gửi từ phiên Claude khác). Phiên Claude khác có thể thêm nháp lời mời qua POST /api/social/action. Hai lượt cách nhau ít nhất ' + r.minGapMin + ' phút.';
}
var SLOT_ST = { stopped: 'anh dừng', ok: 'xong', error: 'lỗi', retry: 'Chrome chưa mở, thử lại', running: 'đang chạy', wait: 'chờ', due: 'tới giờ, sắp chạy', missed: 'bỏ lỡ', off: 'tự chạy tắt' };
function soPlan(p, r) {
  var n = p.next, w = p.week;
  var slots = p.slots.map(function (s) {
    var cls = s.state === 'ok' ? 'ok' : s.state === 'error' ? 'err' : '';
    return '<span class="so-slot ' + cls + '">' + s.hour + 'h · ' + (SLOT_ST[s.state] || s.state) + (s.at ? ' ' + soTime(s.at).slice(6) : '') + '</span>';
  }).join('');
  var ran = (p.runsToday || []).map(function (x) {
    var cls = x.status === 'ok' ? 'ok' : x.status === 'error' ? 'err' : '';
    return '<span class="so-slot ' + cls + '">' + soTime(x.at).slice(6) + ' · ' + (SLOT_ST[x.status] || x.status) + (x.trigger === 'manual' ? ' (anh bấm)' : '') + '</span>';
  }).join('');
  var cu = p.catchup || {};
  var cuLine = cu.nextAt ? 'Lượt bù ' + (cu.due ? 'sắp chạy' : 'lúc ~' + soTime(cu.nextAt).slice(6)) + ': ' + esc(cu.why) : 'Không chạy bù: ' + esc(cu.why || '');
  var todo = [];
  if (p.prospect && p.prospect.take) todo.push('Tìm <b>' + p.prospect.take + '</b> người mới ở ' + p.prospect.companies.map(esc).join(', ') + ', soạn lời mời để anh duyệt');
  todo.push(n.invites ? 'Gửi <b>' + n.invites + '</b> lời mời đã duyệt' + (n.invitesApproved > n.invites ? ' (còn ' + (n.invitesApproved - n.invites) + ' để mai vì chạm trần)' : '')
    : 'Không gửi lời mời nào: ' + (n.invitesApproved ? 'hôm nay đã chạm trần ' + r.caps.invite : 'chưa có lời mời nào được duyệt'));
  if (n.messages) todo.push('Gửi <b>' + n.messages + '</b> tin nhắn đã duyệt');
  todo.push('Kiểm tra <b>' + n.waiting + '</b> người đang chờ nhận lời mời, và kết nối mới 3 ngày');
  todo.push('Đọc hộp thư LinkedIn, ghi ai trả lời');
  todo.push('Ai vừa nhận lời / kết nối mới: soạn tin làm quen, duyệt sẵn, lượt sau gửi luôn (anh vẫn sửa hoặc hủy duyệt được trước đó)');
  var untouched = p.targets.filter(function (t) { return !t.invite; });
  var touched = p.targets.filter(function (t) { return t.invite; }).sort(function (a, b) { return b.invite - a.invite; });
  var byField = {};
  untouched.forEach(function (t) { var k = t.kind === 'agency' ? 'agency' : (t.field || 'khác'); (byField[k] = byField[k] || []).push(t); });
  var dir = '<div class="muted" style="margin-bottom:6px">Khi hôm nay còn thiếu lời mời, mỗi lượt tự tìm tối đa 10 người ở 4 công ty mục tiêu dưới đây (config/muc-tieu.json, công ty chưa tìm lâu nhất đi trước), theo chức danh, rồi soạn lời mời theo mẫu tryoh-linkedin vào mục Chờ anh duyệt. Anh duyệt xong, lượt bù kế tiếp (cách ' + p.retryMin + ' phút) mới gửi. Tối đa ' + p.maxRuns + ' lượt/ngày; cuối tuần không gửi; đang chờ quá 150 lời mời thì ngừng mời mới.</div>' +
    (p.cfgError ? '<div class="bad">' + esc(p.cfgError) + '</div>' : '') +
    '<div style="margin-bottom:6px"><b>Chức danh nhắm tới:</b> ' + p.roles.map(esc).join(', ') + '</div>' +
    '<div><b>Chưa mời ai (' + untouched.length + '/' + p.targets.length + '):</b></div>' +
    Object.keys(byField).map(function (k) {
      return '<div style="margin:4px 0"><span class="muted">' + esc(k) + ':</span> ' + byField[k].map(function (t) { return '<span class="so-chip">' + esc(t.name) + (t.old ? ' · khách cũ' : '') + '</span>'; }).join('') + '</div>';
    }).join('') +
    (touched.length ? '<div style="margin-top:6px"><b>Đã mời (60 ngày):</b> ' + touched.map(function (t) { return '<span class="so-chip done">' + esc(t.name) + ' · ' + t.invite + ' mời, ' + t.accept + ' nhận</span>'; }).join('') + '</div>' : '');
  return '<div class="so-plan">' +
    '<div><h4>Hôm nay</h4><div class="muted" style="font-size:12px">Khung tự chạy</div>' + slots +
    (ran ? '<div class="muted" style="font-size:12px;margin-top:4px">Đã chạy</div>' + ran : '') +
    '<div style="margin-top:6px">' + cuLine + '</div><div class="muted" style="margin-top:4px">Còn được gửi hôm nay: ' + n.inviteRoom + ' lời mời · ' + n.msgRoom + ' tin nhắn. Nháp chờ anh duyệt: ' + n.drafts + '.</div></div>' +
    '<div><h4>Lượt tới sẽ làm</h4><ul>' + todo.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul></div>' +
    '<div><h4>Tuần này (từ thứ Hai)</h4><ul><li><b>' + w.invite + '/' + w.target + '</b> lời mời (' + r.caps.invite + '/ngày × 5 ngày)</li><li>' + w.accept + ' người nhận · ' + w.reply + ' trả lời</li><li>' + n.waiting + ' người đang chờ nhận (45 ngày)</li></ul></div>' +
    '<div class="wide"><h4>Hướng tìm người mới</h4>' + dir + '</div>' +
    '</div>';
}
function soPct(a, b) { return b ? Math.round(a * 100 / b) + '%' : '–'; }
function soTable(head, rows) {
  return '<table class="so-pt"><tr>' + head.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr>' +
    rows.map(function (r) { return '<tr>' + r.map(function (c, i) { return '<td' + (i ? '' : ' class="nm"') + '>' + c + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>';
}
function soPerf(pf, ch) {
  if (ch === 'fb') {
    var fbRows = function (list, name) {
      return list.map(function (x) { return [esc(name ? name(x.name) : x.name), x.n, x.avg, x.good, x.hunt, x.skip]; });
    };
    var H = ['', 'Bài', 'Điểm TB', 'Điểm 4–5', 'Hunt', 'Bỏ'];
    if (!(pf.groups || []).length) return '<div class="muted">Chưa có số liệu. Sau vài lượt chạy, đây sẽ cho thấy group và từ khoá nào ra nhiều cơ hội tốt, và cơ hội nào anh chọn Hunt.</div>';
    return '<p class="lead">30 ngày gần nhất, xếp theo số bài anh chọn Hunt rồi số bài điểm cao.</p>' +
      '<div class="so-pg"><div><b>Theo group</b>' + soTable(H, fbRows(pf.groups)) + '</div>' +
      ((pf.words || []).length ? '<div><b>Theo từ khoá</b>' + soTable(H, fbRows(pf.words)) + '</div>' : '') +
      '<div><b>Theo loại bài</b>' + soTable(H, fbRows(pf.kinds, function (k) { return SO_OK[k] || k; })) + '</div></div>';
  }
  var w = pf.weeks || [], ti = 0, ta = 0, tm = 0, tr = 0;
  w.forEach(function (x) { ti += x.invite; ta += x.accept; tm += x.message; tr += x.reply; });
  if (!w.length) return '<div class="muted">Chưa có số liệu LinkedIn.</div>';
  return '<p class="lead">5 tuần gần nhất: ' + ti + ' lời mời → ' + ta + ' nhận (' + soPct(ta, ti) + ') · ' + tm + ' tin nhắn → ' + tr + ' trả lời (' + soPct(tr, tm) + ').</p>' +
    '<div class="so-pg"><div><b>Theo tuần (bắt đầu thứ Hai)</b>' + soTable(['Tuần', 'Mời', 'Nhận', 'Tỉ lệ nhận', 'Tin nhắn', 'Trả lời'],
      w.map(function (x) { return [esc(x.name), x.invite, x.accept, soPct(x.accept, x.invite), x.message, x.reply]; })) + '</div>' +
    ((pf.orgs || []).length ? '<div><b>Theo công ty (60 ngày)</b>' + soTable(['', 'Mời', 'Nhận', 'Trả lời'],
      pf.orgs.map(function (x) { return [esc(x.name), x.invite, x.accept, x.reply]; })) + '</div>' : '') + '</div>';
}
function soDue(days) { return new Date(Date.now() + days * 86400000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }); }
var SO_LK = { agency: 'Agency', ncc: 'Nhà cung cấp', ca_nhan: 'Cá nhân', gioi_thieu: 'Giới thiệu người khác' };
var SO_LF = [['new', 'Chưa liên hệ'], ['zalo', 'Đã gửi kết bạn'], ['friend', 'Đã đồng ý — nhắn tiếp'], ['known', 'Đã là bạn Zalo — khỏi nhắn'], ['done', 'Xong'], ['skip', 'Bỏ']];
var soLeadF = 'new', soSec = 'opps';
function renderLeads(all) {
  $('so-lf').innerHTML = SO_LF.map(function (f) {
    var n = all.filter(function (l) { return l.status === f[0]; }).length;
    return '<button class="line' + (soLeadF === f[0] ? ' on' : '') + '" data-lf="' + f[0] + '">' + f[1] + ' (' + n + ')</button>';
  }).join('');
  var accs = ((ov && ov.accounts) || []).filter(function (a) { return a.state.kind === 'connected'; });
  var accSel = accs.map(function (a) { return '<option value="' + a.id + '">' + esc(a.label) + '</option>'; }).join('');
  var list = all.filter(function (l) { return l.status === soLeadF; });
  $('so-leads').innerHTML = list.length ? list.map(function (l) {
    var acts = SO_LF.filter(function (f) { return f[0] !== l.status && f[0] !== 'zalo' && f[0] !== 'friend' && f[0] !== 'known'; }).map(function (f) {
      return '<button class="line" data-ls="' + l.id + '" data-st="' + f[0] + '">' + (f[0] === 'new' ? 'Đưa lại Chưa liên hệ' : f[1]) + '</button>';
    }).join('');
    var zalo = l.phone && l.status === 'new'
      ? '<details><summary>' + (l.tried_at ? 'Thử gửi lại kết bạn Zalo ' : 'Kết bạn Zalo ') + esc(l.phone) + '</summary><textarea data-lz="' + l.id + '" maxlength="150">' + esc((so && so.zaloNote) || '') + '</textarea>' +
        '<div class="row">' + (accs.length ? '<select data-la="' + l.id + '">' + accSel + '</select><button class="solid" data-lzs="' + l.id + '">Gửi kết bạn</button>' : '<span class="muted">Chưa có tài khoản Zalo nào kết nối.</span>') + '</div></details>'
      : '';
    return '<div class="so-opp">' +
      '<div class="h"><span class="so-tag">' + esc(SO_LK[l.kind] || l.kind) + '</span><span class="who">' + esc(l.org || l.name) + '</span>' +
        (l.org ? '<span>' + esc(l.name) + '</span>' : '') + (l.phone ? '<span>📞 ' + esc(l.phone) + '</span>' : '') +
        (l.tried_at ? '<span class="so-tag" style="border-color:' + (l.status === 'new' ? '#c76a00;color:#c76a00' : '#2e8b57;color:#2e8b57') + '" title="' + esc(l.result || '') + '">Đã bấm ' + soTime(l.tried_at) + '</span>' : '') +
        '<span class="m">dưới bài ' + esc(l.post_by || '') + ' · thấy ' + soTime(l.found_at) + '</span></div>' +
      (l.offer ? '<div class="a"><b>Chào:</b> ' + esc(l.offer) + '</div>' : '') +
      (l.comment ? '<details><summary>Bình luận</summary><div>' + esc(l.comment) + '</div></details>' : '') +
      (l.result ? '<div class="a' + (l.status === 'new' && l.tried_at ? '' : ' muted') + '">' + (l.status === 'new' && l.tried_at ? '<b>Đã bấm gửi kết bạn nhưng chưa được:</b> ' + esc(l.result.replace(/^bấm gửi [^:]*: /, '')) + ' — thử tài khoản khác, hoặc bấm Bỏ / Xong.' : esc(l.result)) + '</div>' : '') +
      (l.status === 'friend' && l.zalo_uid && l.account_id ? '<div class="row"><button class="solid" data-lo="' + l.account_id + ':' + esc(l.zalo_uid) + '">Mở hội thoại Zalo để nhắn tiếp</button><span class="muted" style="font-size:12px">Bối cảnh + gợi ý nhắn đã ghi sẵn ở ô ghi chú bên phải hội thoại.</span></div>' : '') +
      zalo +
      '<div class="row">' + (l.fb_url ? '<a href="' + esc(l.fb_url) + '" target="_blank" rel="noopener">FB</a>' : '') +
        (l.website ? '<a href="' + esc(/^https?:/.test(l.website) ? l.website : 'https://' + l.website) + '" target="_blank" rel="noopener">Web</a>' : '') +
        (l.email ? '<span>' + esc(l.email) + '</span>' : '') +
        '<a href="' + esc(l.post_url) + '" target="_blank" rel="noopener">Bài</a>' + acts + '</div></div>';
  }).join('') : '<div class="muted">Chưa có ai ở mục này.</div>';
}
function renderOpps(all) {
  $('so-f').innerHTML = SO_OF.map(function (f) {
    var n = all.filter(function (o) { return o.status === f[0]; }).length;
    return '<button class="line' + (soOppF === f[0] ? ' on' : '') + '" data-of="' + f[0] + '">' + f[1] + ' (' + n + ')</button>';
  }).join('');
  var list = all.filter(function (o) { return o.status === soOppF; });
  $('so-opps').innerHTML = list.length ? list.map(function (o) {
    var who = [o.brand, o.org].filter(function (x, i, a) { return x && a.indexOf(x) === i; }).join(' · ');
    var acts = SO_OF.filter(function (f) { return f[0] !== o.status && f[0] !== 'new'; }).map(function (f) {
      return '<button class="' + (f[0] === 'hunt' ? '' : 'line') + '" data-os="' + o.id + '" data-st="' + f[0] + '">' + (f[0] === 'skip' ? 'Bỏ' : f[1]) + '</button>';
    }).join('');
    return '<div class="so-opp">' +
      '<div class="h"><span class="sc s' + o.score + '">' + o.score + '/5</span><span class="so-tag">' + esc(SO_OK[o.kind] || o.kind) + '</span>' +
        '<span class="who">' + esc(who || 'Không rõ công ty') + '</span>' +
        '<span class="m">' + esc(o.group_name) + (o.posted_on ? ' · đăng ' + esc(o.posted_on) : '') + ' · thấy ' + soTime(o.found_at) + '</span></div>' +
      '<div class="a"><b>Đánh giá:</b> ' + esc(o.assessment) + '</div>' +
      '<div class="a"><b>Cách vào:</b> ' + esc(o.approach) + '</div>' +
      '<details data-od="' + o.id + '"' + (soOpen[o.id] ? ' open' : '') + '><summary>Nội dung bài</summary><div>' + esc(o.content) + '</div></details>' +
      (o.comment ? '<details data-od="c' + o.id + '"' + (soOpen['c' + o.id] ? ' open' : '') + '><summary>Bình luận gợi ý</summary><div>' + esc(o.comment) + '</div>' +
        '<div class="row"><button class="line" data-oc="' + o.id + '">Đưa vào hàng chờ duyệt</button></div></details>' : '') +
      '<div class="row"><a href="' + esc(o.post_url) + '" target="_blank" rel="noopener">Mở bài</a>' +
        (o.author_url ? '<a href="' + esc(o.author_url) + '" target="_blank" rel="noopener">FB ' + esc(o.author || 'người đăng') + '</a>' : '<span class="muted">' + esc(o.author || 'Ẩn danh') + ' (chưa có link FB)</span>') + '</div>' +
      '<textarea data-on="' + o.id + '" placeholder="Ghi chú của anh (lưu khi bấm nút)">' + esc(o.note || '') + '</textarea>' +
      (o.task_id
        ? '<div class="row"><span class="so-tag" style="border-color:#2e8b57;color:#2e8b57">Đã giao ' + esc(o.assigned_to || 'sale') + ' · việc #' + o.task_id + '</span>' + acts + '</div></div>'
        : '<div class="row"><button class="solid" data-oa="' + o.id + '">Giao sale</button><select data-ow="' + o.id + '">' +
            (so.sales || []).map(function (n) { return '<option>' + esc(n) + '</option>'; }).join('') + '</select>' +
            '<input type="date" data-od2="' + o.id + '" value="' + soDue(2) + '" title="Hạn">' + acts + '</div></div>');
  }).join('') : '<div class="muted">Không có cơ hội nào ở mục này.</div>';
}
$('b-fb').onclick = function () { if (view === 'social' && soCh === 'fb') showChat(); else showSocial('fb'); };
$('b-li').onclick = function () { if (view === 'social' && soCh === 'li') showChat(); else showSocial('li'); };
$('b-so-refresh').onclick = refreshSocial;
$('b-so-run').onclick = async function () {
  var r = await api('/api/social/' + soCh + '/run', 'POST', {});
  if (!r.ok) alert(r.error || r._status);
  refreshSocial();
};
$('b-so-auto').onclick = async function () {
  if (!so) return;
  $('b-so-auto').disabled = true;
  await api('/api/social/' + soCh + '/pause', 'POST', { on: !!so.auto });
  $('b-so-auto').disabled = false;
  refreshSocial();
};
$('social-view').onclick = async function (e) {
  if (e.target.id === 'so-hunt') { e.preventDefault(); showHunt(); return; }
  var sm = e.target.closest('summary');
  if (sm) { var dd = sm.parentElement.getAttribute('data-od'); setTimeout(function () { soOpen[dd] = sm.parentElement.open; }, 0); return; }
  var f = e.target.closest('[data-of]');
  if (f) { soOppF = f.getAttribute('data-of'); renderOpps(so.opps || []); return; }
  var os = e.target.closest('[data-os]');
  if (os) {
    var oid = os.getAttribute('data-os');
    var note = document.querySelector('[data-on="' + oid + '"]');
    os.disabled = true;
    var ro = await api('/api/social/opp/' + oid, 'POST', { status: os.getAttribute('data-st'), note: note ? note.value : undefined });
    if (!ro.ok) alert('Không lưu được: ' + (ro.error || ro._status));
    refreshSocial();
    return;
  }
  var oa = e.target.closest('[data-oa]');
  if (oa) {
    var aid = oa.getAttribute('data-oa');
    var ow = document.querySelector('[data-ow="' + aid + '"]'), od = document.querySelector('[data-od2="' + aid + '"]'), on = document.querySelector('[data-on="' + aid + '"]');
    oa.disabled = true;
    var ra = await api('/api/social/opp/' + aid + '/assign', 'POST', { owner: ow ? ow.value : undefined, due: od ? od.value : undefined, note: on ? on.value : undefined });
    if (!ra.ok) alert('Không giao được: ' + (ra.error || ra._status));
    else alert('Đã giao ' + ra.owner + ' (việc #' + ra.taskId + ' trong dự án ' + ra.project + ')' + (ra.merged ? ', gộp thêm ' + ra.merged + ' bài trùng công ty' : '') + '. Muốn báo vào nhóm: mở dự án ' + ra.project + ' → Nhắc việc.');
    refreshSocial();
    return;
  }
  var sc = e.target.closest('[data-sec]');
  if (sc) { soSec = sc.getAttribute('data-sec'); renderSocial(); return; }
  var lo = e.target.closest('[data-lo]');
  if (lo) { var lp = lo.getAttribute('data-lo').split(':'); showChat(); openThread(Number(lp[0]), lp[1]); return; }
  var lf = e.target.closest('[data-lf]');
  if (lf) { soLeadF = lf.getAttribute('data-lf'); renderLeads(so.leads || []); return; }
  var ls = e.target.closest('[data-ls]');
  if (ls) {
    ls.disabled = true;
    var rl = await api('/api/social/lead/' + ls.getAttribute('data-ls'), 'POST', { status: ls.getAttribute('data-st') });
    if (!rl.ok) alert('Không lưu được: ' + (rl.error || rl._status));
    refreshSocial();
    return;
  }
  var lz = e.target.closest('[data-lzs]');
  if (lz) {
    var lid = lz.getAttribute('data-lzs');
    var lzn = document.querySelector('[data-lz="' + lid + '"]'), lza = document.querySelector('[data-la="' + lid + '"]');
    lz.disabled = true;
    lz.textContent = 'Đang gửi…';
    var rz = await api('/api/social/lead/' + lid + '/zalo', 'POST', { accountId: lza ? Number(lza.value) : 0, note: lzn ? lzn.value : '' });
    if (!rz.ok) alert('Chưa gửi được: ' + (rz.error || rz.reason || rz._status));
    refreshSocial();
    return;
  }
  if (e.target.id === 'b-so-farm') {
    var fu = $('so-farm-url').value.trim();
    if (!fu) return;
    var rf = await api('/api/social/farm', 'POST', { url: fu });
    if (!rf.ok) { alert(rf.error || rf._status); return; }
    $('so-farm-url').value = '';
    alert('Đã xếp bài này lên đầu: lượt Facebook kế tiếp đọc bình luận của nó trước.');
    return;
  }
  var oc = e.target.closest('[data-oc]');
  if (oc) {
    oc.disabled = true;
    var rc = await api('/api/social/opp/' + oc.getAttribute('data-oc') + '/comment', 'POST', {});
    if (!rc.ok) alert(rc.error || rc._status);
    else alert(rc.created ? 'Đã đưa vào "Chờ anh duyệt" bên dưới.' : 'Bình luận này đã có trong hàng chờ.');
    refreshSocial();
    return;
  }
  if (e.target.id === 'b-so-all') {
    var ids = so.actions.filter(function (a) { return a.status === 'draft' && a.kind === 'invite'; }).map(function (a) { return a.id; });
    e.target.disabled = true;
    e.target.textContent = 'Đang duyệt…';
    for (var i = 0; i < ids.length; i++) {
      var tx = document.querySelector('[data-sx="' + ids[i] + '"]');
      await api('/api/social/action/' + ids[i], 'POST', { status: 'approved', text: tx ? tx.value : undefined });
    }
    refreshSocial();
    return;
  }
  var b = e.target.closest('[data-sa]');
  if (!b) return;
  var id = b.getAttribute('data-sa');
  var ta = document.querySelector('[data-sx="' + id + '"]');
  b.disabled = true;
  var r = await api('/api/social/action/' + id, 'POST', { status: b.getAttribute('data-st'), text: ta ? ta.value : undefined });
  if (!r.ok) alert('Không lưu được: ' + (r.error || r._status));
  refreshSocial();
};
$('so-lessons').onclick = async function (e) {
  var b = e.target.closest('[data-sl]');
  if (!b) return;
  b.disabled = true;
  var r = await api('/api/social/lesson/' + b.getAttribute('data-sl'), 'POST', { on: b.getAttribute('data-on') === '1' });
  if (!r.ok) alert('Không lưu được: ' + (r.error || r._status));
  refreshSocial();
};
['fb', 'li'].forEach(function (ch) { api('/api/social/' + ch).then(function (r) { if (r.ok) soBadge(ch, r); }); });
setInterval(function () {
  var cur = view === 'social' ? soCh : '';
  if (cur && !document.activeElement.matches('[data-sx],[data-on]')) refreshSocial();
  ['fb', 'li'].forEach(function (ch) { if (ch !== cur) api('/api/social/' + ch).then(function (r) { if (r.ok) soBadge(ch, r); }); });
}, 8000);

// Menu xổ lên ở chân thanh trái: gom các mục, nút hiện tổng số thông báo và mục đang mở.
(function () {
  var pop = $('nav-pop'), btn = $('b-navmenu');
  function setOpen(on) { pop.hidden = !on; btn.setAttribute('aria-expanded', on ? 'true' : 'false'); }
  btn.onclick = function (e) { e.stopPropagation(); setOpen(pop.hidden); };
  pop.addEventListener('click', function (e) { if (e.target.closest('.nav')) setOpen(false); });
  document.addEventListener('click', function (e) { if (!pop.hidden && !pop.contains(e.target) && !btn.contains(e.target)) setOpen(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setOpen(false); });
  function sync() {
    var n = 0;
    pop.querySelectorAll('.nav .bad').forEach(function (b) { if (!b.hidden) n += parseInt(b.textContent, 10) || 0; });
    $('nav-total').hidden = !n;
    $('nav-total').textContent = n;
    var act = pop.querySelector('.nav.active .lbl');
    $('nav-cur').textContent = act ? act.textContent : 'Mục khác';
    btn.classList.toggle('active', !!act);
    // Chấm xanh khi Facebook/LinkedIn đang chạy, để nhìn thấy cả lúc menu đóng.
    if (pop.querySelector('.lbl .conn-dot.on, .lbl .conn-dot.warn')) $('nav-cur').insertAdjacentHTML('afterbegin', '<span class="conn-dot on" title="Facebook/LinkedIn đang chạy"></span>');
  }
  new MutationObserver(sync).observe(pop, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class'] });
  sync();
})();

// ── WhatsApp cá nhân (whatsapp.ts): chỉ đọc + trả lời người đã nhắn trước ──
var wa = null, waCur = null, waMsgsKey = '', waQTimer = null, waQrKey = '', waSolo = false;
var WA_STATE = { off: 'Đang tắt (WHATSAPP=off trong .env)', starting: 'Đang kết nối…', logged_out: 'Chưa liên kết', awaiting_qr: 'Đang chờ quét mã', connected: 'Đã kết nối', kicked: 'Bị thay chỗ', error: 'Lỗi' };
function showWhatsapp(solo) {
  hideMemory();
  view = 'wa';
  waSolo = !!solo;
  $('wa-view').classList.toggle('solo', waSolo);
  $('wa-view').hidden = false; $('b-wa').classList.add('active');
  if ($('mail-view')) { $('mail-view').hidden = true; $('b-mail').classList.remove('active'); $('b-cal').classList.remove('active'); }
  $('hunt-view').hidden = true; $('b-hunt').classList.remove('active');
  $('overview').hidden = true;
  $('projects-view').hidden = true; $('b-projects').classList.remove('active');
  $('chat-head').hidden = true; $('msgs').hidden = true; $('composer').hidden = true; $('readonly').hidden = true;
  $('b-overview').classList.remove('active');
  $('app').classList.add('in-chat', 'ov-mode');
  history.replaceState(null, '', waSolo && waCur ? '#w=' + encodeURIComponent(waCur) : '#wa');
  refreshWa();
  renderThreads();
}
/** Bấm hội thoại WhatsApp trong danh sách chung: mở khung chat bên phải như Zalo. */
function openWaChat(jid) {
  waCur = jid; waMsgsKey = ''; waPending = null; $('wa-note').textContent = ''; $('wa-text').value = '';
  $('wa-main').classList.add('open');
  $('wa-main').classList.remove('side-open');
  waProf = null; loadWaProfile(true);
  showWhatsapp(true);
  loadWaChat(true).then(function () { if (!$('wa-form').hidden && !$('wa-text').disabled) $('wa-text').focus(); });
}
$('b-wa').onclick = function () { if (view === 'wa' && !waSolo) showChat(); else showWhatsapp(false); };
$('wa-q').oninput = function () { clearTimeout(waQTimer); waQTimer = setTimeout(refreshWa, 300); };
$('wa-back').onclick = function () {
  if (waSolo) { waCur = null; showChat(); $('back').onclick(); return; }
  waCur = null; $('wa-main').classList.remove('open'); renderWa();
};
async function refreshWa() {
  var r = await api('/api/whatsapp?q=' + encodeURIComponent($('wa-q').value));
  if (!r.ok) { if (view === 'wa') $('wa-sub').textContent = 'Không tải được: ' + (r.error || r._status); return; }
  wa = r;
  $('wa-unread').hidden = !r.unread; $('wa-unread').textContent = r.unread;
  if (view !== 'wa') return;
  if (waSolo) { refreshThreads(); if (waCur) { loadWaChat(false); if (++waProfTick % 5 === 0) loadWaProfile(false); } return; }
  renderWa();
  if (waCur) loadWaChat(false);
}
async function waAction(path, btn) {
  if (btn) btn.disabled = true;
  var r = await api(path, 'POST', {});
  if (!r.ok) $('wa-sub').textContent = 'Lỗi: ' + (r.error || r._status);
  await refreshWa();
}
function renderWa() {
  if (!wa) return;
  var s = wa.state, conn = s.kind === 'connected';
  var why = s.reason || s.message || '';
  $('wa-sub').textContent = conn
    ? 'Số ' + s.phone + (s.name ? ' (' + s.name + ')' : '') + ' · chỉ trả lời người đã nhắn trước, tối đa 40 tin/giờ'
    : (WA_STATE[s.kind] || s.kind) + (why ? ': ' + why : '');
  var acts = '';
  if (conn) acts = '<button class="line" id="b-wa-off" title="Gỡ app khỏi danh sách Thiết bị đã liên kết của WhatsApp. Tin đã lưu vẫn giữ.">Gỡ liên kết</button>';
  else if (s.kind === 'logged_out' || s.kind === 'kicked' || s.kind === 'error') acts = '<button class="solid" id="b-wa-on">' + (s.kind === 'logged_out' ? 'Kết nối WhatsApp' : 'Kết nối lại') + '</button>';
  $('wa-acts').innerHTML = acts;
  if ($('b-wa-on')) $('b-wa-on').onclick = function () { waAction('/api/whatsapp/login', this); };
  if ($('b-wa-off')) $('b-wa-off').onclick = function () {
    var b = this;
    if (b.dataset.sure) { waAction('/api/whatsapp/logout', b); return; }
    b.dataset.sure = '1'; b.textContent = 'Bấm lần nữa để gỡ';
    setTimeout(function () { if (b.isConnected) { delete b.dataset.sure; b.textContent = 'Gỡ liên kết'; } }, 4000);
  };

  var cp = $('wa-connect');
  if (s.kind === 'awaiting_qr') {
    // Mã đổi khoảng 20 giây một lần: tải lại ảnh mỗi 5 giây, giữ nguyên khung để khỏi nháy.
    var key = String(Math.floor(Date.now() / 5000));
    if (cp.hidden || !$('wa-qr-img')) {
      cp.innerHTML = '<div class="wa-qr"><img id="wa-qr-img" alt="Mã QR liên kết WhatsApp"><div class="copy"><b>Quét mã bằng WhatsApp trên điện thoại</b><ol>'
        + '<li>Mở WhatsApp › <b>Cài đặt</b> (iPhone) hoặc dấu <b>⋮</b> (Android)</li>'
        + '<li>Chọn <b>Thiết bị đã liên kết</b> › <b>Liên kết thiết bị</b></li>'
        + '<li>Đưa camera vào mã bên cạnh</li></ol>'
        + '<p class="muted">Mã tự đổi mỗi ~20 giây. Hết lượt thì bấm Kết nối lại. Điện thoại vẫn dùng WhatsApp bình thường, app chỉ là một thiết bị liên kết như WhatsApp Web.</p>'
        + '<div style="border-top:1px solid var(--hair);margin-top:12px;padding-top:12px"><b>Quét không được?</b> Liên kết bằng số điện thoại:'
        + '<div class="row" style="gap:6px;margin-top:6px"><input id="wa-pair-phone" placeholder="Số WhatsApp, vd 0912345678" style="flex:1;min-width:0"><button class="line" id="b-wa-pair">Lấy mã</button></div>'
        + '<div id="wa-pair-out" class="muted" style="margin-top:8px"></div></div></div></div>';
      waQrKey = '';
    }
    if (key !== waQrKey) { waQrKey = key; $('wa-qr-img').src = '/api/whatsapp/qr.png?t=' + key; }
    if (s.pairCode && $('wa-pair-out').dataset.code !== s.pairCode) {
      $('wa-pair-out').dataset.code = s.pairCode;
      $('wa-pair-out').innerHTML = 'Nhập mã này trên điện thoại:<div style="font-size:28px;font-weight:700;letter-spacing:3px;color:var(--ink);margin:4px 0">' + esc(s.pairCode) + '</div>'
        + 'WhatsApp › Thiết bị đã liên kết › Liên kết thiết bị › bấm <b>Liên kết bằng số điện thoại</b> (dòng dưới khung quét), rồi nhập mã.';
    }
    $('b-wa-pair').onclick = async function () {
      var b = this, ph = $('wa-pair-phone').value.trim();
      if (!ph) { $('wa-pair-phone').focus(); return; }
      b.disabled = true; $('wa-pair-out').textContent = 'Đang xin mã…';
      var r = await api('/api/whatsapp/pair', 'POST', { phone: ph });
      b.disabled = false;
      if (!r.ok) { $('wa-pair-out').textContent = 'Chưa lấy được mã: ' + (r.error || r._status); return; }
      $('wa-pair-out').dataset.code = '';
      await refreshWa();
    };
    cp.hidden = false;
  } else if (!conn && !wa.chats.length) {
    cp.innerHTML = '<div class="hunt-empty" style="text-align:left;margin-top:16px">Bấm <b>Kết nối WhatsApp</b> rồi quét mã QR bằng điện thoại, giống WhatsApp Web. Sau đó tin mới (và tin khoảng 90 ngày gần đây) hiện ở đây, và mỗi ngày anh chat với ai sẽ được ghi vào Bộ nhớ chung.<br><br>'
      + '<b>Lưu ý:</b> đây là cách kết nối không chính thức. Để giữ an toàn số, app chỉ cho <b>trả lời người đã nhắn anh trước</b>, không nhắn hàng loạt hay mở lời với người lạ.</div>';
    cp.hidden = false;
  } else cp.hidden = true;
  $('wa-main').hidden = !conn && !wa.chats.length;

  $('wa-chats').innerHTML = wa.chats.length ? wa.chats.map(function (c) {
    return '<li class="' + (waCur === c.jid ? 'on' : '') + '" data-jid="' + esc(c.jid) + '">' + avatar('', c.name)
      + '<div class="t"><div class="r1"><b>' + esc(c.name) + '</b>' + (c.isGroup ? '<span class="chip">nhóm</span>' : '') + '<span class="tm">' + timeOf(c.lastAt) + '</span></div>'
      + '<div class="r2"><span>' + (c.lastFromSelf ? 'Anh: ' : '') + esc(c.lastText) + '</span>' + (c.unread ? '<span class="wa-n">' + c.unread + '</span>' : '') + '</div></div></li>';
  }).join('') : '<li class="empty">' + ($('wa-q').value ? 'Không thấy hội thoại nào khớp.' : 'Chưa có tin nào. Tin mới đến sẽ hiện ở đây.') + '</li>';
  $('wa-chats').querySelectorAll('li[data-jid]').forEach(function (li) {
    li.onclick = function () {
      waCur = li.dataset.jid; waMsgsKey = ''; waPending = null; $('wa-note').textContent = '';
      $('wa-main').classList.add('open');
      renderWa(); loadWaChat(true);
    };
  });
  if (!waCur) { $('wa-name').textContent = 'Chọn một hội thoại'; $('wa-hsub').textContent = ''; $('wa-msgs').innerHTML = ''; $('wa-form').hidden = true; }
}
async function loadWaChat(jump) {
  var jid = waCur;
  var r = await api('/api/whatsapp/chats/' + encodeURIComponent(jid));
  if (!r.ok || waCur !== jid) return;
  var c = (wa && wa.chats.filter(function (x) { return x.jid === jid; })[0]) || { name: jid, phone: '', isGroup: false, canReply: false, unread: 0 };
  $('wa-name').textContent = c.name;
  $('wa-hsub').textContent = 'WhatsApp' + (c.isGroup ? ' · nhóm' : (c.phone && c.phone !== c.name ? ' · ' + c.phone : ''));
  var last = r.messages[r.messages.length - 1];
  var key = jid + ':' + r.messages.length + ':' + (last ? last.msgId + last.text.length : '');
  if (key !== waMsgsKey) {
    waMsgsKey = key;
    var box = $('wa-msgs');
    var nearEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    var prev = null;
    box.innerHTML = r.messages.length ? r.messages.map(function (m) {
      var cont = prev && prev.isSelf === m.isSelf && prev.fromName === m.fromName && Date.parse(m.at) - Date.parse(prev.at) < 300000;
      prev = m;
      var by = m.isSelf ? (m.by === 'inbox' ? ' · gửi từ app' : ' · từ điện thoại') : '';
      return '<div class="msg' + (m.isSelf ? ' me' : '') + (cont ? ' cont' : '') + '" title="' + esc(new Date(m.at).toLocaleString('vi-VN') + by) + '">'
        + (c.isGroup && !m.isSelf && !cont && m.fromName ? '<div class="from">' + esc(m.fromName) + '</div>' : '')
        + esc(m.text) + '<div class="tm">' + hhmm(new Date(m.at)) + '</div></div>';
    }).join('') : '<div class="empty">Chưa có tin.</div>';
    if (jump || nearEnd) box.scrollTop = box.scrollHeight;
  }
  var connected = wa && wa.state.kind === 'connected';
  $('wa-form').hidden = !c.canReply;
  $('wa-text').disabled = !connected; $('b-wa-send').disabled = !connected; $('b-wa-file').disabled = !connected;
  if (!c.canReply) $('wa-note').textContent = 'Người này chưa nhắn anh trước. Để giữ an toàn số, app chỉ trả lời, không mở lời. Cần nhắn thì nhắn từ điện thoại.';
  else if (!connected) $('wa-note').textContent = 'WhatsApp chưa kết nối, chưa gửi được.';
  else if ($('wa-note').dataset.err !== '1' && !waPending) $('wa-note').textContent = '';
  if (c.unread) { c.unread = 0; api('/api/whatsapp/chats/' + encodeURIComponent(jid) + '/read', 'POST', {}).then(refreshWa); }
}
// ── Hồ sơ khách WhatsApp: như cột phải của Zalo ──
var waProf = null, waProfTick = 0;
async function loadWaProfile(withManual) {
  var jid = waCur;
  if (!jid) return;
  var r = await api('/api/whatsapp/chats/' + encodeURIComponent(jid) + '/profile');
  if (!r.ok || waCur !== jid) return;
  renderWaSide(r.profile, withManual);
  if (withManual) loadWaLegal(jid);
}
function renderWaSide(p, withManual) {
  waProf = p;
  $('wa-main').classList.toggle('has-side', !p.isGroup);
  if (p.isGroup) return;
  $('wa-party-btns').innerHTML = PARTY.map(function (x) {
    return '<button class="' + (p.party === x[0] ? 'solid' : 'line') + '" data-party="' + x[0] + '">' + x[1] + '</button>';
  }).join('');
  if (withManual || document.activeElement !== $('wa-party-org')) $('wa-party-org').value = p.partyOrg || '';
  var aiOn = !!(ov && ov.ai && ov.ai.enabled);
  $('b-wa-notes').disabled = !aiOn;
  var a = p.ai;
  if (!a) {
    $('wa-ai').innerHTML = '<span class="muted">' + (!aiOn ? 'AI đang tắt.' : 'Chưa có. AI sẽ tự ghi sau tin tiếp theo của khách, hoặc bấm Cập nhật.') + '</span>';
  } else {
    var rows = [['Tên', a.name], ['SĐT', a.phone], ['Email', a.email], ['Công ty', a.company], ['Địa chỉ', a.address], ['Thái độ', SENTIMENT[a.sentiment] || a.sentiment]]
      .filter(function (r) { return r[1]; })
      .map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + esc(r[1]) + '</dd>'; }).join('');
    $('wa-ai').innerHTML =
      '<div style="color:var(--ink)">' + esc(a.summary) + '</div>' +
      (rows ? '<dl style="margin-top:10px">' + rows + '</dl>' : '') +
      '<div class="k">Nhu cầu</div>' + list(a.needs) +
      '<div class="k">Việc cần làm</div>' + list(a.followUps) +
      (a.tags && a.tags.length ? '<div class="tags">' + a.tags.map(function (x) { return '<span class="chip">' + esc(x) + '</span>'; }).join('') + '</div>' : '') +
      '<div class="muted" style="margin-top:10px">Cập nhật ' + (p.aiUpdatedAt ? new Date(p.aiUpdatedAt).toLocaleString('vi-VN') : '') + '</div>';
  }
  if (withManual) { $('wa-manual').value = p.manual || ''; $('wa-manual-status').textContent = ''; }
  $('wa-side-id').textContent = 'WhatsApp · ' + (p.phone || p.jid);
}
async function loadWaLegal(jid) {
  var r;
  try { r = await api('/api/legal?thread=' + encodeURIComponent(jid)); } catch (e) { return; }
  if (waCur !== jid) return;
  var ents = r.ok ? r.entities : [];
  $('wa-legal').innerHTML = ents.length ? ents.map(function (e) {
    var rows = LEGAL_FIELDS.slice(1).filter(function (f) { return e[f[0]]; })
      .map(function (f) { return '<dt>' + f[1] + '</dt><dd>' + esc(e[f[0]]) + '</dd>'; }).join('');
    return '<div style="margin-bottom:12px"><div style="color:var(--ink);font-weight:600">' + esc(e.name) + '</div>' + (rows ? '<dl style="margin-top:6px">' + rows + '</dl>' : '') + '</div>';
  }).join('') : 'Chưa thấy. Khi khách gửi tên công ty + MST / địa chỉ xuất hoá đơn, AI tự lưu ở đây và vào Bộ nhớ chung.';
}
async function saveWaParty(party) {
  if (!waCur) return;
  var r = await api('/api/whatsapp/chats/' + encodeURIComponent(waCur) + '/party', 'POST', { party: party, org: $('wa-party-org').value.trim() });
  if (r.ok) { renderWaSide(r.profile, false); refreshThreads(); }
}
$('wa-party-btns').onclick = function (e) {
  var b = e.target.closest('[data-party]');
  if (!b || !waProf) return;
  var x = b.getAttribute('data-party');
  saveWaParty(waProf.party === x ? '' : x);
};
$('b-wa-party-org').onclick = function () { saveWaParty(waProf ? waProf.party || '' : ''); };
$('b-wa-manual').onclick = async function () {
  if (!waCur) return;
  var r = await api('/api/whatsapp/chats/' + encodeURIComponent(waCur) + '/manual', 'POST', { text: $('wa-manual').value });
  $('wa-manual-status').textContent = r.ok ? 'Đã lưu ' + new Date().toLocaleTimeString('vi-VN') : 'Lưu lỗi';
};
$('b-wa-notes').onclick = async function () {
  if (!waCur) return;
  var b = this, jid = waCur;
  b.disabled = true; $('wa-ai').innerHTML = '<span class="muted">AI đang đọc hội thoại…</span>';
  var r = await api('/api/whatsapp/chats/' + encodeURIComponent(jid) + '/notes', 'POST', {});
  b.disabled = false;
  if (waCur !== jid) return;
  if (r.ok) renderWaSide(r.profile, false);
  else $('wa-ai').innerHTML = '<span class="muted">Chưa cập nhật được: ' + esc(r.error || String(r._status)) + '</span>';
};
$('wa-prof').onclick = function () { $('wa-main').classList.add('side-open'); };
$('wa-side-close').onclick = function () { $('wa-main').classList.remove('side-open'); };

// File đính kèm cho WhatsApp: chọn xong hiện tên ở dòng ghi chú, bấm Gửi mới đi.
var waPending = null;
function waNote(msg, err) { $('wa-note').dataset.err = err ? '1' : ''; $('wa-note').textContent = msg; }
$('b-wa-file').onclick = function () { $('wa-file').click(); };
$('wa-file').onchange = function () {
  var file = this.files && this.files[0];
  this.value = '';
  if (!file) return;
  if (!/[.][a-z0-9]{1,8}$/i.test(file.name)) { waNote('File cần có đuôi (ví dụ .pdf, .docx).', true); return; }
  if (file.size > FILE_MAX) { waNote('File quá lớn (tối đa 25MB).', true); return; }
  if (!file.size) { waNote('File rỗng.', true); return; }
  var reader = new FileReader();
  reader.onload = function () {
    waPending = { name: file.name, data: reader.result };
    var kb = file.size / 1024;
    waNote('📎 ' + file.name + ' · ' + (kb > 1024 ? (kb / 1024).toFixed(1) + ' MB' : Math.max(1, Math.round(kb)) + ' KB') + '. Gõ lời nhắn nếu muốn, rồi bấm Gửi. ');
    var x = document.createElement('a'); x.href = '#'; x.textContent = 'Bỏ file';
    x.onclick = function (ev) { ev.preventDefault(); waPending = null; waNote(''); };
    $('wa-note').appendChild(x);
    $('wa-text').focus();
  };
  reader.onerror = function () { waNote('Không đọc được file này.', true); };
  reader.readAsDataURL(file);
};

$('wa-form').onsubmit = async function (e) {
  e.preventDefault();
  var t = $('wa-text').value.trim();
  if ((!t && !waPending) || !waCur) return;
  $('b-wa-send').disabled = true;
  var payload = { text: t };
  if (waPending) payload.file = waPending;
  var r = await api('/api/whatsapp/chats/' + encodeURIComponent(waCur) + '/send', 'POST', payload);
  $('b-wa-send').disabled = false;
  if (r.ok) { $('wa-text').value = ''; waPending = null; waNote(''); waMsgsKey = ''; await loadWaChat(true); refreshWa(); }
  else { $('wa-note').dataset.err = '1'; $('wa-note').textContent = 'Chưa gửi được: ' + (r.error || r._status); }
};
$('wa-text').onkeydown = function (e) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('wa-form').requestSubmit(); }
};

// ── Tab Cuộc gọi (ghi âm 2 chiều trên Mac, tự gỡ băng, note & chạy lệnh 1 chạm) ──
var callsList = [], callsHealthData = null, callCurId = null, callCurDetail = null, macRecording = false, macRecSec = 0;
function fmtDur(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  var m = Math.floor(sec / 60), s = sec % 60;
  return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
}
function hasMacRecorder() {
  return Boolean(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.callRecorder);
}
window.__setMacRecState = function (on, sec) {
  macRecording = Boolean(on);
  macRecSec = Number(sec || 0);
  var b = $('b-call-rec');
  if (!b) return;
  b.classList.toggle('on', macRecording);
  b.textContent = macRecording ? ('⏹ Dừng ghi & note (' + fmtDur(macRecSec) + ')') : '● Ghi cuộc gọi';
};
window.__onMacCallIngested = function (id) {
  callCurId = Number(id) || null;
  showCalls();
  if (callCurId) loadCallDetail(callCurId);
};
function showCalls() {
  view = 'calls';
  hideMemory();
  $('calls-view').hidden = false;
  if ($('mail-view')) { $('mail-view').hidden = true; $('b-mail').classList.remove('active'); $('b-cal').classList.remove('active'); }
  $('hunt-view').hidden = true; $('b-hunt').classList.remove('active');
  $('overview').hidden = true;
  $('projects-view').hidden = true; $('b-projects').classList.remove('active');
  $('chat-head').hidden = true; $('msgs').hidden = true; $('composer').hidden = true; $('readonly').hidden = true;
  $('b-calls').classList.add('active');
  $('b-overview').classList.remove('active');
  $('app').classList.add('in-chat', 'ov-mode');
  history.replaceState(null, '', '#calls');
  if (typeof syncNavBtn === 'function') syncNavBtn();
  refreshCalls();
}
$('b-calls').onclick = function () { if (view === 'calls') showChat(); else showCalls(); };
function renderCallStatusBadge(c) {
  if (c.status === 'transcribing') return '<span class="call-pill run">Đang gỡ băng…</span>';
  if (c.status === 'analyzing') return '<span class="call-pill run">AI đang note…</span>';
  if (c.status === 'error') return '<span class="call-pill bad">Lỗi</span>';
  if (c.pending_actions > 0) return '<span class="call-pill warn">' + c.pending_actions + ' lệnh chờ</span>';
  return '<span class="call-pill ok">Đã note</span>';
}
function renderCallsList() {
  var el = $('calls-list');
  if (!callsList.length) {
    el.innerHTML = '<div class="hunt-empty">Chưa có cuộc gọi nào.</div>';
    return;
  }
  el.innerHTML = callsList.map(function (c) {
    var act = Number(c.id) === Number(callCurId) ? ' active' : '';
    var sub = [c.customer_name, c.customer_org, c.duration_sec ? fmtDur(c.duration_sec) : '', timeOf(c.created_at)].filter(Boolean).join(' · ');
    return '<div class="call-item' + act + '" data-cid="' + c.id + '">' +
      '<div class="ct">' + esc(c.title || 'Cuộc gọi #' + c.id) + '</div>' +
      '<div class="cm">' + renderCallStatusBadge(c) + '<span>' + esc(sub) + '</span></div>' +
      '</div>';
  }).join('');
  el.querySelectorAll('.call-item').forEach(function (node) {
    node.onclick = function () { loadCallDetail(Number(node.dataset.cid)); };
  });
}
function formatTranscriptHtml(text) {
  return String(text || '').split(String.fromCharCode(10)).map(function (line) {
    var safe = esc(line);
    if (safe.indexOf('] Trí:') !== -1) return safe.replace('Trí:', '<span class="sp-me">Trí:</span>');
    if (safe.indexOf('] Khách:') !== -1) return safe.replace('Khách:', '<span class="sp-kh">Khách:</span>');
    return safe;
  }).join('<br>');
}
function renderActionCard(a) {
  var p = a.payload || {};
  var kindLabel = a.kind === 'zalo' ? '💬 Nhắn Zalo' : a.kind === 'email' ? '✉️ Gửi Gmail' : a.kind === 'calendar' ? '📅 Đặt lịch Calendar' : a.kind;
  var statusPill = a.status === 'done' ? '<span class="call-pill ok">Đã chạy ✅</span>'
    : a.status === 'skipped' ? '<span class="call-pill">Đã bỏ qua</span>'
    : a.status === 'error' ? '<span class="call-pill bad">Lỗi</span>'
    : '<span class="call-pill warn">Chờ duyệt</span>';
  var body = '';
  var dis = a.status === 'done' || a.status === 'skipped' ? ' disabled' : '';
  if (a.kind === 'zalo') {
    body = '<div class="act-grid">' +
      '<div class="act-row2">' +
        '<label>Người nhận / tên Zalo<input data-f="threadName" value="' + esc(p.threadName || '') + '"' + dis + '></label>' +
        '<label>SĐT hoặc threadId Zalo<input data-f="threadId" placeholder="Tự khớp theo tên/SĐT" value="' + esc(p.threadId || p.phone || '') + '"' + dis + '></label>' +
      '</div>' +
      '<label>Nội dung tin nhắn<textarea data-f="text"' + dis + '>' + esc(p.text || '') + '</textarea></label>' +
    '</div>';
  } else if (a.kind === 'email') {
    body = '<div class="act-grid">' +
      '<div class="act-row2">' +
        '<label>Người nhận (To)<input data-f="to" value="' + esc(p.to || '') + '" placeholder="email@congty.com"' + dis + '></label>' +
        '<label>CC<input data-f="cc" value="' + esc(p.cc || '') + '"' + dis + '></label>' +
      '</div>' +
      '<label>Tiêu đề<input data-f="subject" value="' + esc(p.subject || '') + '"' + dis + '></label>' +
      '<label>Nội dung email<textarea data-f="body" style="min-height:110px"' + dis + '>' + esc(p.body || '') + '</textarea></label>' +
    '</div>';
  } else if (a.kind === 'calendar') {
    var atts = Array.isArray(p.attendees) ? p.attendees.join(', ') : (p.attendees || '');
    body = '<div class="act-grid">' +
      '<label>Tiêu đề lịch hẹn<input data-f="title" value="' + esc(p.title || '') + '"' + dis + '></label>' +
      '<div class="act-row3">' +
        '<label>Ngày (YYYY-MM-DD)<input data-f="date" value="' + esc(p.date || '') + '"' + dis + '></label>' +
        '<label>Giờ (HH:MM)<input data-f="time" value="' + esc(p.time || '') + '" placeholder="14:00"' + dis + '></label>' +
        '<label>Phút<input data-f="minutes" type="number" value="' + esc(p.minutes || 60) + '"' + dis + '></label>' +
      '</div>' +
      '<div class="act-row2">' +
        '<label>Email khách mời (cách nhau dấu phẩy)<input data-f="attendees" value="' + esc(atts) + '"' + dis + '></label>' +
        '<label>Địa điểm<input data-f="location" value="' + esc(p.location || '') + '"' + dis + '></label>' +
      '</div>' +
      '<label>Ghi chú buổi hẹn<textarea data-f="description"' + dis + '>' + esc(p.description || '') + '</textarea></label>' +
      '<label style="display:flex;align-items:center;gap:6px;font-weight:500"><input type="checkbox" data-f="meet" style="width:auto"' + (p.meet ? ' checked' : '') + dis + '> Tạo link Google Meet tự động</label>' +
    '</div>';
  }
  var btns = '';
  if (a.status === 'pending' || a.status === 'error') {
    btns = '<div class="act-btns">' +
      '<button class="solid" data-act-run="' + a.id + '">✅ Chạy ngay</button>' +
      '<button class="line" data-act-skip="' + a.id + '">Bỏ qua</button>' +
      '<span class="muted" data-act-msg="' + a.id + '">' + (a.status === 'error' ? esc('Lỗi: ' + (a.result || '')) : '') + '</span>' +
    '</div>';
  } else if (a.result) {
    btns = '<div class="act-btns"><span class="muted">' + esc(a.result) + '</span></div>';
  }
  return '<div class="act-card ' + esc(a.status) + '" data-aid="' + a.id + '" data-akind="' + esc(a.kind) + '">' +
    '<div class="act-head"><b>' + esc(kindLabel) + '</b><span>' + esc(a.title || '') + '</span>' + statusPill + '</div>' +
    body + btns + '</div>';
}
function collectActionPayload(card, kind, orig) {
  var p = Object.assign({}, orig || {});
  card.querySelectorAll('[data-f]').forEach(function (inp) {
    var k = inp.dataset.f;
    if (inp.type === 'checkbox') p[k] = inp.checked;
    else if (inp.type === 'number') p[k] = Number(inp.value) || 60;
    else p[k] = inp.value;
  });
  if (kind === 'zalo' && p.threadId && p.threadId.indexOf('0') === 0 && p.threadId.length <= 12) {
    p.phone = p.threadId; p.threadId = '';
  }
  if (kind === 'calendar' && typeof p.attendees === 'string') {
    p.attendees = p.attendees.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  }
  return p;
}
function renderCallDetail() {
  var el = $('call-detail');
  var c = callCurDetail;
  if (!c) {
    el.innerHTML = '<div class="hunt-empty">Chọn một cuộc gọi ở cột trái hoặc bấm <b>● Ghi cuộc gọi</b> (⌥⌘R) để bắt đầu.</div>';
    return;
  }
  var nj = c.notes_json || {};
  var metaBits = [
    c.customer_name && ('Khách: ' + c.customer_name),
    c.customer_org && ('Công ty: ' + c.customer_org),
    c.customer_phone && ('SĐT: ' + c.customer_phone),
    c.customer_email && ('Email: ' + c.customer_email),
    c.duration_sec ? ('Thời lượng: ' + fmtDur(c.duration_sec)) : '',
  ].filter(Boolean);
  var html = '<div style="display:flex;align-items:flex-start;gap:10px;margin-bottom:12px;flex-wrap:wrap">' +
    '<div style="flex:1;min-width:220px">' +
      '<h3 style="margin:0 0 6px">' + esc(c.title || 'Cuộc gọi #' + c.id) + '</h3>' +
      '<div class="muted" style="font-size:13px">' + esc(metaBits.join(' · ') || timeOf(c.created_at)) + '</div>' +
      '<div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">' +
        renderCallStatusBadge(c) +
        (c.memory_saved ? '<span class="call-pill ok">Đã tự ghi Bộ nhớ chung ✅</span>' : '') +
        (nj.funnelUpdated ? '<span class="call-pill ok">Đã cập nhật Phễu (' + esc(nj.stage || '') + ')</span>' : '') +
      '</div>' +
    '</div>' +
    '<div style="display:flex;gap:6px">' +
      (c.transcript ? '<button class="line" id="b-call-re">Phân tích lại</button>' : '') +
      '<button class="line" id="b-call-del">Xoá</button>' +
    '</div>' +
  '</div>';

  if (c.status === 'error') {
    html += '<div class="call-card" style="border-color:#fca5a5;background:#fef2f2"><b>Lỗi xử lý:</b> ' + esc(c.error || 'Không rõ') + '</div>';
  }
  if (c.status === 'transcribing' || c.status === 'analyzing') {
    html += '<div class="call-card"><b>' + (c.status === 'transcribing' ? '🎙️ Whisper local đang gỡ băng 2 chiều…' : '🤖 Claude đang tóm tắt, ghi Bộ nhớ chung & tách lệnh…') + '</b><div class="muted" style="margin-top:4px">Trang tự cập nhật mỗi vài giây.</div></div>';
  }
  if (c.audio_file) {
    html += '<div class="call-card"><audio controls style="width:100%" src="/api/calls/' + c.id + '/audio"></audio></div>';
  }

  if (c.actions && c.actions.length) {
    html += '<div style="margin-bottom:16px"><h4 style="margin:0 0 8px;font-size:13.5px;color:var(--ash);text-transform:uppercase">⚡ Lệnh chờ Trí bấm duyệt (1 chạm)</h4>' +
      c.actions.map(renderActionCard).join('') + '</div>';
  }

  if (c.summary || (nj.keyPoints && nj.keyPoints.length) || (nj.tasks && nj.tasks.length)) {
    html += '<div class="call-card"><h4>📝 Tóm tắt & Việc nội bộ đã tự ghi</h4>';
    if (c.summary) html += '<p style="margin:0 0 10px;line-height:1.55">' + esc(c.summary) + '</p>';
    if (nj.keyPoints && nj.keyPoints.length) {
      html += '<div style="margin-bottom:8px"><b>Ý chính:</b><ul style="margin:4px 0 0 18px;padding:0">' +
        nj.keyPoints.map(function (k) { return '<li style="margin-bottom:3px">' + esc(k) + '</li>'; }).join('') + '</ul></div>';
    }
    if (nj.commitments && nj.commitments.length) {
      html += '<div style="margin-bottom:8px"><b>Cam kết:</b><ul style="margin:4px 0 0 18px;padding:0">' +
        nj.commitments.map(function (cm) { return '<li style="margin-bottom:3px"><b>' + (cm.who === 'minh' ? 'Mình' : 'Khách') + ':</b> ' + esc(cm.what) + (cm.due ? ' (' + esc(cm.due) + ')' : '') + '</li>'; }).join('') + '</ul></div>';
    }
    if (nj.tasks && nj.tasks.length) {
      html += '<div><b>Việc nội bộ đã tự thêm vào Bộ nhớ chung:</b><ul style="margin:4px 0 0 18px;padding:0">' +
        nj.tasks.map(function (t) { return '<li style="margin-bottom:3px">☐ ' + esc(t.title) + (t.due ? ' <span class="call-pill">' + esc(t.due) + '</span>' : '') + (t.body ? ' — <span class="muted">' + esc(t.body) + '</span>' : '') + '</li>'; }).join('') + '</ul></div>';
    }
    if (nj.memoryInfo) html += '<div class="muted" style="margin-top:8px;font-size:12px">' + esc(nj.memoryInfo) + '</div>';
    html += '</div>';
  }

  if (c.transcript) {
    html += '<div class="call-card"><h4>🗣️ Bản gỡ băng (Trí / Khách)</h4><div class="call-tr">' + formatTranscriptHtml(c.transcript) + '</div></div>';
  }

  el.innerHTML = html;

  if ($('b-call-del')) $('b-call-del').onclick = async function () {
    if (!confirm('Xoá cuộc gọi này và file ghi âm?')) return;
    await api('/api/calls/' + c.id, 'DELETE');
    callCurId = null; callCurDetail = null;
    refreshCalls();
  };
  if ($('b-call-re')) $('b-call-re').onclick = async function () {
    this.disabled = true; this.textContent = 'Đang phân tích…';
    var r = await api('/api/calls/' + c.id + '/reanalyze', 'POST', {});
    if (r.ok) { callCurDetail = r.call; renderCallDetail(); refreshCalls(); }
    else { alert('Lỗi: ' + (r.error || r._status)); this.disabled = false; this.textContent = 'Phân tích lại'; }
  };
  el.querySelectorAll('[data-act-run]').forEach(function (btn) {
    btn.onclick = async function () {
      var aid = Number(btn.dataset.actRun);
      var card = btn.closest('.act-card');
      var orig = (c.actions || []).find(function (x) { return Number(x.id) === aid; });
      var payload = collectActionPayload(card, card.dataset.akind, orig && orig.payload);
      btn.disabled = true; btn.textContent = 'Đang chạy…';
      var r = await api('/api/calls/actions/' + aid + '/run', 'POST', { payload: payload });
      if (r.ok) { await loadCallDetail(c.id); refreshCalls(); }
      else {
        btn.disabled = false; btn.textContent = '✅ Chạy ngay';
        var msg = el.querySelector('[data-act-msg="' + aid + '"]');
        if (msg) msg.textContent = 'Lỗi: ' + (r.error || r._status);
      }
    };
  });
  el.querySelectorAll('[data-act-skip]').forEach(function (btn) {
    btn.onclick = async function () {
      var aid = Number(btn.dataset.actSkip);
      btn.disabled = true;
      await api('/api/calls/actions/' + aid + '/skip', 'POST', {});
      await loadCallDetail(c.id); refreshCalls();
    };
  });
}
async function loadCallDetail(id) {
  callCurId = id;
  renderCallsList();
  var r = await api('/api/calls/' + id);
  if (r.ok) { callCurDetail = r.call; renderCallDetail(); }
}
async function refreshCalls() {
  var r;
  try { r = await api('/api/calls'); } catch (e) { return; }
  if (!r.ok) return;
  callsHealthData = r.health || null;
  callsList = r.calls || [];
  var pend = (callsHealthData && callsHealthData.pendingActions) || 0;
  var badge = $('calls-pending');
  if (badge) { badge.hidden = !pend; badge.textContent = String(pend); }
  if (typeof syncNavBtn === 'function') syncNavBtn();
  var hEl = $('calls-health');
  if (hEl && callsHealthData) {
    if (callsHealthData.processing > 0) { hEl.className = 'call-pill run'; hEl.textContent = 'Đang xử lý ' + callsHealthData.processing + ' cuộc gọi…'; }
    else if (callsHealthData.ready) { hEl.className = 'call-pill ok'; hEl.textContent = 'Whisper local sẵn sàng · ' + callsHealthData.whisperModel; }
    else { hEl.className = 'call-pill warn'; hEl.textContent = 'Chưa đủ Whisper/model'; }
  }
  if (view === 'calls') {
    renderCallsList();
    if (!callCurId && callsList.length) { loadCallDetail(callsList[0].id); }
    else if (callCurId) {
      var found = callsList.find(function (x) { return Number(x.id) === Number(callCurId); });
      if (found && (!callCurDetail || found.status !== callCurDetail.status || found.updated_at !== callCurDetail.updated_at)) {
        loadCallDetail(callCurId);
      }
    }
  }
}
$('b-call-rec').onclick = function () {
  if (!hasMacRecorder()) {
    alert('Mở app "Trợ lý" trên Mac rồi bấm nút 🎙️ trên thanh tiêu đề hoặc thanh menu (phím tắt ⌥⌘R) để ghi âm 2 chiều Zalo/Meet!');
    return;
  }
  var hint = $('call-hint').value.trim() || (currentData && currentData.thread ? currentData.thread.name : '');
  window.webkit.messageHandlers.callRecorder.postMessage({
    action: 'toggle',
    customerHint: hint,
    accountId: current ? current.acc : null,
    threadId: current ? current.tid : '',
  });
};
$('b-call-upload').onclick = function () { $('call-file').click(); };
$('call-file').onchange = function () {
  var file = this.files && this.files[0];
  this.value = '';
  if (!file) return;
  if (file.size > 40 * 1024 * 1024) { alert('File tối đa 40MB.'); return; }
  var reader = new FileReader();
  reader.onload = async function () {
    var r = await api('/api/calls/upload', 'POST', {
      name: file.name,
      data: reader.result,
      customerHint: $('call-hint').value.trim(),
      accountId: current ? current.acc : null,
      threadId: current ? current.tid : '',
    });
    if (r.ok && r.call) { callCurId = r.call.id; refreshCalls(); loadCallDetail(r.call.id); }
    else alert('Không tải lên được: ' + (r.error || r._status));
  };
  reader.readAsDataURL(file);
};
$('b-call-text').onclick = async function () {
  var txt = prompt('Dán nội dung/transcript cuộc gọi để AI tự note & tách lệnh:');
  if (!txt || !txt.trim()) return;
  var r = await api('/api/calls/text', 'POST', {
    transcript: txt.trim(),
    customerHint: $('call-hint').value.trim(),
    accountId: current ? current.acc : null,
    threadId: current ? current.tid : '',
  });
  if (r.ok && r.call) { callCurId = r.call.id; callCurDetail = r.call; renderCallDetail(); refreshCalls(); }
  else alert('Lỗi: ' + (r.error || r._status));
};

// Cập nhật bản chạy xong thì trang cũ tự tải lại (khi anh không đang gõ), khỏi phải bấm Cmd+R.
var BUILD = '__BUILD__';
setInterval(function () {
  fetch('/healthz', { cache: 'no-store' }).then(function (res) {
    var b = res.headers.get('X-Build');
    var typing = document.activeElement && document.activeElement.matches('input, textarea, [contenteditable]') && document.activeElement.value;
    if (b && b !== BUILD && !typing) location.reload();
  }).catch(function () {});
}, 20000);

refreshOverview().then(refreshThreads).then(function () {
  // Mở lại đúng chỗ sau khi tải lại trang: #sales hoặc #t=<accountId>/<threadId>.
  var h = location.hash;
  if (h === '#hunt') { showHunt(); return; }
  if (h === '#memory') { showMemory(); return; }
  if (h === '#calls') { showCalls(); return; }
  if (h === '#wa') { showWhatsapp(false); return; }
  if (h.indexOf('#w=') === 0) { openWaChat(decodeURIComponent(h.slice(3))); return; }
  if (h === '#phieu') { showFunnel(); return; }
  if (h === '#mkt') { showMarketing(); return; }
  if (h === '#fb' || h === '#li') { showSocial(h.slice(1)); return; }
  if (h === '#mail') { showMail(false); return; }
  if (h === '#cal') { showMail(true); return; }
  if (h === '#sales' || !(ov && ov.accounts && ov.accounts.length)) { showOverview(); return; }
  if (h === '#projects') { showProjects(); return; }
  // Không dùng regex ở đây: chuỗi này nằm trong template literal, dấu gạch ngược bị nuốt.
  if (h.indexOf('#t=') === 0) {
    var rest = h.slice(3), slash = rest.indexOf('/');
    if (slash > 0) openThread(Number(rest.slice(0, slash)), decodeURIComponent(rest.slice(slash + 1)));
  }
});
refreshGoogle().then(refreshHome);
setInterval(refreshHome, 10000);
setInterval(refreshGoogle, 30000);
setInterval(refreshOverview, 3000);
setInterval(refreshThreads, 5000);
setInterval(function () { if (view === 'projects') refreshProjects(); }, 15000);
refreshHunt();
setInterval(function () { if (view === 'hunt' || (hunt && hunt.scanning)) refreshHunt(); }, 4000);
setInterval(refreshHunt, 60000);
refreshUsage();
setInterval(refreshUsage, 30000);
refreshWa();
refreshCalls();
// Đang mở tab thì 3 giây một lần; ở tab khác chỉ cần số chưa đọc, 15 giây.
var waTick = 0;
setInterval(function () { if (view === 'wa' || ++waTick % 5 === 0) refreshWa(); }, 3000);
setInterval(function () { if (view === 'calls' || (callsHealthData && callsHealthData.processing > 0)) refreshCalls(); }, 4000);
setInterval(refreshCalls, 20000);
setInterval(function () { refreshCurrent(false); }, 3000);
</script>
</body>
</html>`;
}
