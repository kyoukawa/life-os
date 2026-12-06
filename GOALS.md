# 交付目标

总目标：将生活 OS 做成可离线运行的 Android APK，并作为 MIT 开源项目发布到 GitHub。

## 分工

- 集成 Agent：Android 容器、原生文档导入导出、返回键、构建、测试与发布。
- 文档 Agent：README、LICENSE、隐私政策、贡献说明、GitHub CI；仅修改文档与 workflow。
- 审查 Agent：只读审查 Android 桥接、数据保护和生命周期，不修改业务代码。

## 验收

- [x] 检测 JDK 21、Android SDK 36。
- [x] 创建 Capacitor Android 工程，内置 Web 资源，无远程 server.url。
- [x] Android 文档选择器备份导入导出、系统返回键和恢复计时接入完成（待真机验证）。
- [x] Web 10 项单元测试、全部浏览器 E2E 和生产构建通过。
- [x] Android APK 编译成功并通过 apksigner v2 签名验证。
- [x] 排除个人记录、APK、签名密钥、SDK 本机路径和 Agent 会话。
- [x] 许可证、隐私说明、构建与使用文档齐全。
- [x] GitHub 公开仓库推送成功：<https://github.com/kyoukawa/life-os>（MIT，main 分支）。

## 已知限制

已连接 Android 真机，但首次 ADB 安装被设备拒绝（`Failure [-99]`），等待用户允许 USB 安装后重试；尚未完成应用真机测试。APK 编译与静态审查不等于真机实测。没有云同步或后台计时通知。

## 多 Agent 审查结果

独立文档 Agent 完成开源文档和 CI 示例（发布凭据缺少 `workflow` 权限，示例放在 `docs/`，尚未启用）；只读审查 Agent 发现三项问题，集成 Agent 已修复：

- 导出 JSON 先写应用私有临时文件，仅将小文件标识存入 Activity 状态，避免大 Bundle。
- 监听 `appRestoredResult`，复用校验、确认和快照流程处理进程重建后的备份结果。
- 清空数据时同时移除 `life-os:before-import`，存储失败不再显示成功。
