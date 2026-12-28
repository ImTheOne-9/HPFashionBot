---
name: cskh-studio-sync
description: "Đồng bộ hai chiều Trung Tâm Trực Ca CSKH Thời Trang, Tư Vấn Size, Đánh Giá & Kiểm Duyệt Vùng B qua memory/cskh-studio.md đầy đủ chi tiết sản phẩm và hội thoại như Seller Center."
tags: ecommerce, cskh, fashion, customer-care, shopee, tiktok-shop
---

# Đồng bộ Trung Tâm Trực Ca CSKH Thời Trang (`cskh-studio-sync`)

Giao diện 3 tab CSKH đọc và lưu dữ liệu trực tiếp tại `memory/cskh-studio.md` qua công cụ `<skillDir>/scripts/cskh-studio.mjs`.

## Quy tắc Đọc JSON Siêu Tiết Kiệm Token & Đầy Đủ Chi Tiết Seller Center (BẮT BUỘC)

1. **Dùng công cụ lõi `agent_browser_json` để đọc JSON API Hộp thư Chat & Đánh giá (0 token bơm hook):**
   - Mở khung Chat / Quản lý Đánh giá trên Shopee hoặc TikTok Shop bằng `agent_browser_open({ url, noSnapshot: true })`.
   - Gọi `agent_browser_json({ source: "network", action: "list" })` rồi `action: "read"` hoặc `action: "save"` để lấy dữ liệu JSON hộp thư, % phản hồi SLA và đánh giá 1–3 sao — **TUYỆT ĐỐI KHÔNG** chụp `agent_browser_snapshot` lặp lại từng hội thoại.
2. **Bắt buộc ghi ĐẦY ĐỦ bối cảnh sản phẩm & hội thoại (không để thẻ chung chung 1 dòng):**
   - Với mỗi ca chat chưa trả lời, trích xuất từ JSON Seller Center đầy đủ các trường sau để nhân sự duyệt ngay trên bảng mà không cần mở lại Seller:
     - `productCode` (mã mẫu/SKU như `VD901`, `HP74`), `productName` (tên mẫu đầy đủ), `productVariant` (màu/size đang xem), `productPrice` (giá bán), `productImage` (URL ảnh thumbnail), `productUrl` (URL sản phẩm).
     - `recentMessages`: mảng 3–5 tin nhắn gần nhất giữa khách và shop (`{ sender: "customer" | "shop", text, time?, kind?: "text" | "product" | "order" | "image" }`).
     - `orderCode` & `orderSummary` (tên SP trong đơn + trạng thái vận chuyển nếu khách hỏi về đơn hàng).
     - `stockSizeNote`: đối chiếu nhanh tồn kho theo màu/size & thông số bảng size mẫu đó (đọc từ kho/hồ sơ shop nếu có).
     - `chatUrl` (URL mở thẳng hội thoại khách trên Seller Center) & `lastMessageAt`.
3. **Ghi hàng loạt 1 lệnh (`batch-json`):**
   - Phân loại P0/P1/P2, soạn `safeDraftReply` đúng mã mẫu/size và sạch 100% Vùng B, rồi đẩy toàn bộ `sla`, `tickets`, `reviews` trong **1 lệnh `batch-json` duy nhất**.

## Các lệnh CLI của `cskh-studio.mjs`

```sh
node "<skillDir>/scripts/cskh-studio.mjs" summary
node "<skillDir>/scripts/cskh-studio.mjs" batch-json /tmp/cskh-sync.json
# Định dạng JSON cho từng ticket:
# {
#   "sla": { "currentChatResponsePct": 99.7, "shopRating": 4.9 },
#   "tickets": [{
#     "customerName": "hanongqua",
#     "orderCode": "CHƯA CÓ MÃ ĐƠN",
#     "priority": "P2",
#     "category": "consult_p2",
#     "productCode": "VD901",
#     "productName": "Áo thun trễ vai VD901",
#     "productVariant": "Trắng · 2XL",
#     "productPrice": "189.000đ",
#     "productImage": "https://...",
#     "productUrl": "https://...",
#     "stockSizeNote": "2XL Trắng tạm hết (dự kiến về cuối tuần); XL Trắng còn 6",
#     "chatUrl": "https://banhang.shopee.vn/webchat/conversations?...",
#     "lastMessageAt": "08:15",
#     "recentMessages": [
#       { "sender": "customer", "kind": "product", "text": "Đang xem Áo VD901 Trắng 2XL", "time": "08:14" },
#       { "sender": "customer", "text": "2xl knao về hàng ạ", "time": "08:15" }
#     ],
#     "customerMessage": "2xl knao về hàng ạ",
#     "safeDraftReply": "Dạ mẫu Áo VD901 màu trắng size 2XL đang tạm hết, dự kiến về hàng cuối tuần này ạ..."
#   }],
#   "reviews": [...]
# }

node "<skillDir>/scripts/cskh-studio.mjs" check-message --text "Nội dung tin nhắn dự kiến gửi khách"
node "<skillDir>/scripts/cskh-studio.mjs" set-sla --chat-pct 96 --rating 4.9
node "<skillDir>/scripts/cskh-studio.mjs" upsert-ticket --customer "hanongqua" --product-code "VD901" --product-name "Áo VD901" --variant "Trắng · 2XL" --msg "2xl knao về hàng ạ" --reply "..."
node "<skillDir>/scripts/cskh-studio.mjs" upsert-review --order "261225ABC" --sku "Áo VD901" --stars 2 --comment "..." --reply "..."
```
