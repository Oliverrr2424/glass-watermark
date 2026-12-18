# Glass Watermark

[打开照片水印工具](https://oliverrr2424.github.io/glass-watermark/)

在本机读取照片的机型、拍摄参数、时间和坐标，生成液态玻璃水印。每项信息都能编辑或隐藏。导出前请确认是否要把坐标印在照片上。

- 网页可选择 JPEG、HEIC 或原图和配套 MOV，也可导入 ZIP 或 LIVP。实况导出为 ZIP，解压后可将 JPEG 和 MOV 一起导入 Mac「照片」。浏览器只收到静态图时无法恢复原始动态画面。
- 可选飘雪或雨滴。静态照片启用天气后也可导出 GIF 或实况文件对。
- iOS 工程使用系统选图与 PhotoKit 写入相册。需要 iOS 18.4 或更高版本，尚未完成真机验证。

## 开发

安装 Node.js 后运行 `npm ci`、`npm test` 和 `npm run build`。GitHub Pages 从 main 的 docs 目录发布。可用 `python3 -m http.server 8765 -d docs` 本地预览。

在 Mac 上运行 `npm ci` 后打开 `ios/Watermark.xcodeproj`，选择自己的签名团队和设备。Xcode 构建时会打包离线编辑器。

玻璃渲染器来自 [webgl-apple-liquid-glass](https://github.com/Oliverrr2424/webgl-apple-liquid-glass)。详见 [MIT 许可证](LICENSE)。
