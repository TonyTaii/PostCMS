# PostCMS Studio — Workspace Agent Rules

## 1. Quy tắc bắt buộc khi sử dụng Skill `ui-ux-pro-max`

- Dự án có cài đặt skill **`ui-ux-pro-max`** tại `.agents/skills/ui-ux-pro-max/` (nguồn: `https://github.com/nextlevelbuilder/ui-ux-pro-max-skill`).
- **TUYỆT ĐỐI KHÔNG tự ý sử dụng bừa hoặc tự động kích hoạt** skill `ui-ux-pro-max` khi build, chỉnh sửa, hay thiết kế lại giao diện frontend.
- **BẮT BUỘC hỏi xác nhận người dùng trước** (ví dụ: *"Bạn có muốn mình dùng skill `ui-ux-pro-max` để thiết kế/build phần frontend này không?"*) và **chỉ sử dụng khi người dùng đồng ý rõ ràng** cho tác vụ đó.
- Nếu người dùng không yêu cầu hoặc từ chối, chỉ chỉnh sửa frontend trực tiếp theo design hiện có của PostCMS Studio (Tailwind CSS v4 + hệ thống Dark/Light mode sẵn có trong `local-cms/client/src/index.css`).

## 2. Quy tắc kiểm thử trước khi push

- `cd local-cms && npm run typecheck && npm run build:all` phải pass 0 lỗi.
- `cd publisher-worker && npm run typecheck && npm test` phải pass 100% khi có chỉnh sửa Worker.
