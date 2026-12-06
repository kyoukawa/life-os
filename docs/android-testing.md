# Android 调试与验收

## 已完成的本机验证

- 使用 JDK 21、Android SDK/API 36、Build Tools 36.0.0 编译 debug APK。
- APK 通过 apksigner 的 v2 签名验证；这是测试签名，不是商店发布签名。
- 在一台 Android 17 真机通过 ADB 安装并启动。
- 连接本应用 WebView 的调试端口，确认运行平台为 `android`、未注册 Service Worker。
- UI 新建、完成一条唯一测试任务，刷新 WebView 后状态仍保留；之后仅删除生成的测试任务。
- 验证各模块导航及 347 × 715 CSS 像素布局，没有横向溢出或测试期间的 JS 异常。
- 真机发现小屏侧栏底部设置入口不可达，已通过侧栏纵向滚动修复；相同尺寸纳入 Web 回归测试。
- 产品测试阶段重新构建并覆盖安装 v0.2.0（`adb install -r` 成功）。该构建静态校验结果：v2 签名有效、1 个签名者、`assets/public` 9 个文件、4,357,496 字节、产物内无 `.map`／`server/`／`tests/`／密钥文件。
- 同一轮真机屏幕全程锁定（`mWakefulness=Dozing`），WebView 报 `visible:false` 后调试端口连接超时，因此**新构建的布局与交互未复测**，只完成静态校验与安装。

## 仍待验证

系统文件选择器已能打开，但由于手机自动锁屏，**文件实际保存、重新导入、取消与系统返回键等流程尚未完成验收**。未验证其他 Android 版本、OEM、云盘文件提供方或系统杀进程后的选择器恢复。刷新持久化测试不等于完整进程重启、重启手机或长期存储可靠性测试。

## 锁屏状态下的功能检查（可选）

`tests/android-cdp-functional.mjs` 只做 DOM 层检查（运行平台、无 Service Worker、模块切换有主标题、设置页入口、刷新后数据保留），明确**不检查布局、手势、原生选择器与返回键**。屏幕锁定时它通常会因 devtools 连接超时而失败，这是预期结果，不能算通过。

## 复现 WebView 冒烟测试

只对你拥有并允许调试的设备执行。先构建、安装并打开 debug APK，解锁并保持亮屏。不要将 ADB 或 WebView 调试端口暴露到公网。

```bash
adb devices
adb install -r artifacts/life-os-debug.apk
adb shell am start -n io.github.kyoukawa.lifeos/.MainActivity
adb shell pidof io.github.kyoukawa.lifeos
# 用上一条命令返回的 PID 替换 <PID>
adb forward tcp:9223 localabstract:webview_devtools_remote_<PID>
node tests/android-smoke.mjs
adb forward --remove tcp:9223
```

测试默认连接本机 `http://127.0.0.1:9223`，可以通过 `ANDROID_CDP_URL` 指定其他本机端口。脚本只连接 `https://localhost/` 的应用页面，不清空数据、不替换备份；会添加再删除一条唯一的测试任务。异常中断时可能留下该测试任务，可在应用里手动删除。不要在测试同时编辑记录。

截图保存在 Git 忽略的 `screenshots/android-webview.png`，可能包含个人信息，**不要公开上传**。本项目不会将设备序列号、日志、截图或备份提交到 Git。

## 人工验收清单

- [ ] 飞行模式下首次安装启动与二次启动（不要在他人手机上擅自切换网络）。
- [ ] 新建记录，彻底结束应用进程，重新启动后保留。
- [ ] 导出到用户选择的位置，确认 JSON 可读取；取消导出不报成功。
- [ ] 导入有效备份，确认后替换并保留导入前快照；取消不改数据。
- [ ] 非法 JSON、超大备份、云端文件读写错误有明确提示，不覆盖当前数据。
- [ ] 打开键盘、弹窗、导航菜单与子页面时，系统返回键行为合理。
- [ ] 后台再回到应用时计时恢复；完成后不重复计入历史。
- [ ] 系统终止后台进程后，文档选择器结果能够恢复处理。
- [ ] 更新安装保留数据；签名冲突时不擅自卸载。

仅在所有对应步骤实际通过后更新验证结论。不要为了自动化测试关闭手机的安全校验，也不要清除用户已有数据。
