# 参与贡献

感谢关注生活 OS！本项目使用 MIT 许可，贡献内容应确保有权以该许可提供，并尊重第三方许可。

## 提交问题与改动

- 在 https://github.com/kyoukawa/life-os/issues 描述复现步骤、预期与实际行为，以及浏览器或 Android / WebView 版本。
- 使用演示或虚构数据复现。不要上传个人 JSON 备份、本地存储、私人截图、设备标识、签名密钥或令牌；日志分享前请脱敏。
- 功能较大的变更先讨论，保持改动聚焦，同时更新相关测试、README 和隐私说明。
- 保持本地优先原则；增加联网、权限、数据迁移或存储行为时，必须明确说明风险，不能静默上传数据。

## 开发与验证

准备 Node.js 24，克隆仓库后执行：

```bash
npm ci
npm test
npm run build
npm run dev
```

Web E2E 单独运行：

```bash
npm run test:e2e
```

它依赖自行安装的 Chromium / Chrome / Edge，可用 `BROWSER_PATH` 指定路径；不会自动下载浏览器。测试使用临时浏览器上下文和本机 5178 端口，并在 `screenshots/` 生成截图。截图和本地数据不要提交或上传为 CI 产物。不要对真实数据运行破坏性测试。

修改 Android 相关代码还需 JDK 21、Android SDK API 36、Build Tools 36.0.0，设置 `JAVA_HOME` 与 `ANDROID_HOME` 后运行：

```bash
npm run android:build
```

产物 `artifacts/life-os-debug.apk` 仅供测试，使用 debug 签名。最低配置 minSdk 24，不等于已验证所有 Android 7.0+ 设备。正式 release 签名和发布尚未就绪，不提交密钥、密码、`local.properties`、APK 或个人数据。

## 测试状态必须如实说明

在 PR 中列出实际执行的命令和结果，未执行的检查明确标注。当前 v0.2.0 尚未完成 Android 真机测试，Web E2E 不能验证原生 SAF、返回键、前后台切换或各厂商兼容性。

涉及 Android 行为时，建议用虚构数据验证首次离线启动、SAF 取消与失败处理、备份往返、返回键、前后台专注恢复、清除数据后的行为。请记录设备与系统版本，不要据构建成功宣称设备测试通过。

`docs/github-actions.example.yml` 提供尚未启用的 CI 示例（发布凭据缺少 `workflow` 权限）。启用后只执行模型测试、Web 构建和 debug APK 构建并上传该 APK；不运行浏览器 E2E 或设备测试，不配置 release secrets，不自动发布。以实际工作流结果为准，不预先声称 CI 已通过。
