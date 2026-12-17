#!/bin/bash
# Ghi vào bộ nhớ chung của cổng (tab "Bộ nhớ chung"). Claude gọi script này trong
# mọi phiên làm việc, ở bất kỳ thư mục nào, sau mỗi lần tiếp xúc / nói về ai đó.
#
#   scripts/nho.sh <<'JSON'
#   { "people": [{ "name": "…", "org": "…", "title": "…", "email": "…", "linkedin": "…",
#                  "relation": "lead", "stage": "tiep_can", "note": "…", "tags": ["…"],
#                  "verified": true }],
#     "orgs":   [{ "name": "…", "kind": "brand", "note": "…", "zone": true }],
#     "events": [{ "person": "tên | email | URL LinkedIn", "org": "…", "kind": "linkedin",
#                  "title": "…", "body": "…", "at": "2026-10-06T09:00:00+07:00", "key": "…" }],
#     "links":  [{ "a": "…", "b": "…", "kind": "sếp của", "note": "…" }] }
#   JSON
#
#   scripts/nho.sh --tim "từ khoá"   → tìm trong bộ nhớ (in JSON gọn)
#   scripts/nho.sh --nguoi <id>      → hồ sơ + dòng thời gian một người
#   scripts/nho.sh --mau ["từ khoá"] → thư mẫu (email hay gửi lại) ở tab Mail
#   scripts/nho.sh --luu-mau <<'JSON' {"key":"…","name":"…","grp":"gioi_thieu","subject":"…",
#                  "body":"… {ten} … {cong_ty} …","note":"gửi khi nào, đính kèm gì"} JSON
#     grp: gioi_thieu | hen_gap | follow_up | bao_gia | cam_on | noi_bo | khac.
#     Mẫu Claude ghi được đánh dấu "AI soạn"; mẫu Trí đã sửa tay thì không bị đè.
#
# kind của event: linkedin | email | zalo | whatsapp | goi | gap | ghi_chu | viec (việc có "due" YYYY-MM-DD).
# Người được tìm theo email → LinkedIn → Zalo → SĐT → tên; chưa có thì tạo mới.
# "key" chống ghi trùng khi chạy lại (vd "gmail:<threadId>").
# Tab Bộ nhớ chỉ hiện người CÓ QUAN HỆ THẬT; người mới gửi LinkedIn / email chưa ai
# trả lời vẫn được lưu nhưng nằm ở Hộp chờ. Đặt "verified": true khi người đó đã trả
# lời, đã gặp / gọi, hoặc đã nhận việc. "zone": true đặt công ty làm vùng khách lớn.
set -euo pipefail

ENV="${ZALO_ENV:-$HOME/zalo-ca-nhan/.env}"
TOKEN="$(grep -E '^GATEWAY_TOKEN=' "$ENV" | tail -1 | cut -d= -f2-)"
PORT="$(grep -E '^PORT=' "$ENV" | tail -1 | cut -d= -f2- || true)"
BASE="http://127.0.0.1:${PORT:-8788}/api/memory"
AUTH=(-H "Authorization: Bearer $TOKEN")

case "${1:-}" in
  --tim)
    curl -sf "${AUTH[@]}" --get --data-urlencode "q=${2:-}" "$BASE" \
      | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s);console.log(JSON.stringify({people:r.people.map(p=>({id:p.id,name:p.name,title:p.title,org:p.org,email:p.email,phone:p.phone,linkedin:p.linkedin,relation:p.relation,stage:p.stage,verified:p.verified,lastAt:p.lastAt,note:p.note})),orgs:r.orgs.map(o=>({id:o.id,name:o.name,kind:o.kind,people:o.people})),events:r.events.slice(0,30).map(e=>({at:e.at,kind:e.kind,person:e.person,org:e.org,title:e.title}))},null,1))})'
    ;;
  --nguoi)
    curl -sf "${AUTH[@]}" "$BASE/person/${2:?id}"
    ;;
  --mau)
    curl -sf "${AUTH[@]}" --get --data-urlencode "q=${2:-}" "${BASE%/memory}/mail-templates" \
      | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s);console.log(JSON.stringify(r.templates.map(t=>({id:t.id,key:t.key,name:t.name,grp:t.grp,uses:t.uses,subject:t.subject,body:t.body,note:t.note})),null,1))})'
    ;;
  --luu-mau)
    node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);j.byAi=true;process.stdout.write(JSON.stringify(j))})' \
      | curl -sf "${AUTH[@]}" -H 'Content-Type: application/json' --data-binary @- "${BASE%/memory}/mail-templates"
    echo
    ;;
  *)
    curl -sf "${AUTH[@]}" -H 'Content-Type: application/json' --data-binary @- "$BASE/remember"
    echo
    ;;
esac
