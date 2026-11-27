# Shadowmoon Hub

> 打开即用，一步直达

一个入口，把家族里所有应用摆在一起。不用记路径、不用翻开始菜单。

属于 **Shadowmoon** 桌面应用家族。每个应用都能单独使用，接入协作总线后可与其它应用联动 ——
散是满天星，聚是一个整体。

## 功能

- 列出家族全部应用，按用途分组
- 一键启动，或深链跳转（`shadowmoon://`）
- 最近使用记录，常用的排前面
- 接入协作总线，作为中枢转发指令

## 技术栈

- **外壳**：Tauri 2（Windows 原生窗口 + WebView2）
- **前端**：React 19 + TypeScript + Vite
- **后端**：Rust

## 开发

```bash
npm install

npm run dev        # 前端开发服务器，默认 http://localhost:1420
npm run tauri dev  # 启动桌面外壳（会自己拉起上面的 dev server）
```

后端测试：

```bash
cd src-tauri
cargo test
```

## 打包

```bash
npm run tauri build
```

产物在 `src-tauri/target/release/bundle/` 下（NSIS 安装包）。

## 许可

[MIT](LICENSE)
