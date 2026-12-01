# 短剧 AI 聊天火花与图像接入

顶部火花显示当前账号的可用余额，数据来自 AI 聊天服务的余额接口。一次聊天的结算状态和实际消费按原请求号查询。

## 请求地址和身份

使用现有 AI 聊天基地址（通常已包含 `/ai-chat`），拼接下表中的路径。请求沿用发送聊天消息时的 `X-Package-Name` 和原始 `Authorization`。

| 接口 | 用途 |
| --- | --- |
| `GET /api/v1/coins/balance` | 查询当前账号的可用火花余额 |
| `GET /api/v1/generations/coins?clientRequestId=<原请求号>` | 查询本次消费、结算状态和当前余额 |
| `GET /api/v1/generations/status?clientRequestId=<原请求号>` | 钱包查询失败或流断开时，独立确认原请求的生成及结算状态 |

## 顶部余额

```json
{
  "code": 0,
  "message": "success",
  "data": { "remainingCoins": 18 }
}
```

- 打开聊天页、返回前台或充值成功后调用余额接口。切换账号或产品时清除上一身份的余额，并丢弃上一身份迟到的响应。
- 只有 `code=0` 且 `data.remainingCoins` 为非负整数时更新火花。真实余额为 `0` 时显示 `0 火花`。
- `code=-502` 代表账本响应不合法，`code=-503` 代表账本暂不可读。即使 HTTP 为 200，也按业务码判断。查询失败时保留同一身份的上次有效值。首次查询失败时显示暂不可用，有新的有效结果后清除错误状态。
- SSE 的 `usage` 可能省略 `remainingCoins`。顶部余额由余额接口统一更新，消费金额和占位状态都不参与余额计算。

## 发送时余额不足

短剧文字聊天在调用模型前校验钱包。正式计费走预扣，影子模式也要求钱包至少有 1 个可用火花。

- SSE `error.code=INSUFFICIENT_BALANCE` 时结束本次发送状态，展示充值提示。用户充值后可重新发起聊天。
- SSE `error.code=BILLING_RESERVE_FAILED` 时展示计费服务暂不可用。余额可能仍然有效，保留上次查询结果。
- `start` 只表示请求已受理。前端仍须处理后续的余额不足错误。

## 聊天结束后的刷新

1. 发送消息时保存客户端生成的 `clientRequestId`，收到 SSE `start` 后沿用该请求号关联结算。
2. 收到 `done` 可立即结束聊天加载状态。正式文字聊天的扣费异步结算，收到 `usage.billingPending=true` 或结算字段缺失时，保留原请求号并退避查询 `/generations/coins`。
3. 匹配原请求号且明确返回 `billingPending=false` 后，对顶部火花重新调用一次 `/coins/balance`。多个请求分别跟踪，某条请求待结算不阻塞其他余额刷新。
4. 消费查询暂时失败时，可用 `/generations/status` 确认原请求状态。退出页面后保留待确认的请求号，返回页面时按原请求号继续查询，无需重发聊天消息。

```json
{
  "code": 0,
  "message": "success",
  "data": {
    "clientRequestId": "request-uuid",
    "remainingCoins": 17,
    "consumedCoins": 1,
    "billingPending": false,
    "billingStatus": "SETTLED"
  }
}
```

| `billingStatus` | 前端处理 |
| --- | --- |
| `PENDING`、`UNAVAILABLE` | 保持待确认，按原请求号退避查询 |
| `SETTLED` | 结算已确认，刷新余额。小数费用会累计，本次整数消费可以为零 |
| `CANCELED` | 取消预扣已确认，刷新余额 |
| `NOT_REQUIRED` | 此请求无需结算，结束等待并刷新余额 |

## 图像标签接入

把「图像生成功能尚未上线」占位提示替换为发送流程。用户选择「图像」并输入描述后，沿用当前聊天会话、鉴权头和 POST SSE 客户端，发送 `generationType: "IMAGE"`。聊天标签发送 `"CHAT"`。

```http
POST /api/v1/conversations/messages/stream
X-Package-Name: <当前产品包名>
Authorization: <当前登录 Token 原值>
Content-Type: application/json
Accept: text/event-stream, application/json

{
  "conversationId": "当前会话 ID",
  "clientRequestId": "本次发送的唯一请求 ID",
  "content": "画一张日落时分的矿山和旧皮卡",
  "generationType": "IMAGE"
}
```

`content` 最长 4000 字符。每次主动发送生成一个新的 `clientRequestId`，生成期间禁用本次发送入口。断线、超时或重复请求时，先按原请求号查询状态和当前会话历史，避免自动换号重复生成和扣费。

| SSE 事件 | 前端处理 |
| --- | --- |
| `start` | 按 `messageId` 创建加载中的图像气泡。图像的 `contentType` 为 `2` |
| `image` | 用 `mediaUrl` 渲染当前可见图片，保存 `imageId`、`locked` 和 `unlockCoins` |
| `usage` | 记录消费状态。`billingStatus=PENDING` 时按原请求号继续查结算 |
| `done` | 结束加载并恢复发送，刷新顶部余额。图片地址取自 `image` 事件 |
| `error` | 结束加载并恢复发送。预检错误可能先于 `start` 返回 |

```text
event: image
data: {"contentType":2,"imageId":"image-uuid","mediaType":"image/png","mediaUrl":"https://example.com/preview.png","locked":true,"unlockCoins":10}
```

- `error.code=-102` 或 `action=RECHARGE` 时展示充值提示。短剧生图的可用余额门槛默认是 3 火花，由后端配置和校验。生成费用与解锁费用分别结算。
- 后端也可能在打开 SSE 前返回普通 JSON，例如鉴权、参数或角色图像配置错误。按响应的 `Content-Type` 选择解析方式，使用实际错误提示。
- `locked=true` 时展示服务端返回的打码图和 `unlockCoins`。用户确认后发送 `POST /api/v1/generatedImages/unlock`，请求体为 `{"imageId":"image-uuid"}`。成功后用 `data.mediaUrl` 和 `data.locked` 更新气泡，再刷新余额。解锁接口的余额不足业务码也是 `-102`。
- 回读 `GET /api/v1/conversations/messages?conversationId=<当前会话 ID>` 时，用历史消息的 `id` 合并气泡。图片资产 ID 对应历史字段 `generatedImageId`，历史的 `mediaUrl`、`locked` 和 `unlockCoins` 可直接恢复展示。

## 联调验收

- 进入聊天页能显示钱包的真实余额，合法零余额显示为 `0 火花`。
- 零余额时发送消息或点继续回复，收到余额不足提示，页面不会收到新的 AI 正文。
- 普通付费消息完成后先显示回复，待结算确认后顶部余额与余额接口一致。
- 模拟钱包暂时不可用或 SSE 缺少余额，顶部保留上次有效值。钱包恢复后刷新为真实余额。
- 进行两次结算或切换账号时，顶部余额不被旧请求或其他账号的响应覆盖。
- 切到图像标签输入描述，收到 `image` 后显示图片。刷新页面可从历史恢复同一张图。余额不足时显示充值提示，锁定图片解锁后更新原气泡和余额。
