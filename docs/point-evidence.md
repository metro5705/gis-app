# 点位保存：媒体和验收工作量校验

- 施工新建：`POST /api/points` 使用 `multipart/form-data`，`point` 字段为原 JSON 请求体（含 `view_mode`），`before_media` 为重复文件字段。至少一个整改前文件，最多三个；每个文件沿用既有图片/视频限制。服务端在附件保存完成后才写入点位。施工批量导入不带附件，只有管理员可确认后导入。
- 施工变更到 `green`（已完工）或 `yellow`（待割接）：必须先用 `POST /api/points/:id/images` 的 `after` 阶段上传文件，再变更进度。
- 验收变更到 `accepted`（验收通过）或 `rectification_required`（验收需整改）：验收阶段必须有文件，验收工作量使用本次提供的有效值或已保存的值，至少填一项。显式填写 `0` 属于已填写，空白项不计。非进度变更不重新检查历史点位。
- 缺项请求返回 HTTP `422`、`code: "POINT_REQUIREMENTS_UNMET"`、中文 `error`、缺项列表 `missing` 和布尔值 `can_override`。仅当 `can_override` 为 `true` 才展示强制操作；管理员明确确认后，重发相同请求并在 JSON 顶层（multipart 的 `point` 对象内）加入 `force_requirements: true`。服务端只允许内置管理员确认，且在操作日志记录缺项。其他用户不能强制保存。
- 旧客户端在点位保存后才提交整改前附件，与新校验不兼容；使用新版客户端或网页版新建。
- 反向代理应允许该站点接收约 151 MiB 的 multipart 请求（最多三个 50 MiB 视频和少量表单开销）；后端仍逐个检查文件和数量。不要因此提高其他站点的限制。
