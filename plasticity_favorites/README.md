# Plasticity 收藏栏拖拽排序

**暂停安装。** 上一版安装器改动了 Windows Plasticity 26.1.3 的窗口入口，实机出现无法启动的情况。恢复原始入口后，已确认 Plasticity 可以正常启动。

## 恢复 Plasticity

1. 退出 Plasticity。若任务管理器中还有卡住的 Plasticity 进程，先结束该进程。
2. 双击 `Restore-Favorites-Reorder.cmd`，粘贴上次安装时选择的 `Plasticity.exe` 完整路径。若仍使用旧版安装包，用该包里的 `Install-Favorites-Reorder.cmd` 加 `-Remove` 参数即可恢复。
3. 看到 `The original Plasticity window entry is restored` 后，直接打开同一路径下的 `Plasticity.exe`。若提示 `already present`，原始入口文件已在位。

也可以从本目录在 PowerShell 运行以下命令，并替换实际路径。

```powershell
.\Install-Favorites-Reorder.cmd -Remove -PlasticityExe "E:\Plasticity\app-26.1.3\Plasticity.exe"
```

恢复对象是安装目录中的 `resources\app\.webpack\renderer\app_window\index.html`。旧安装器的原始备份是旁边的 `index.html.pl-mspd-favorites.original`。恢复程序可以从带有完整插件标记的入口重建原文件，并校验它与官方 26.1.3 安装包中的入口一致。[官方 26.1.3 安装包](https://github.com/nkallen/plasticity/releases/tag/v26.1.3)

## 开发验证

`favorites-reorder.js` 是收藏排序原型，`Enable-Favorites-Reorder.plfavorites.json` 是原型的拖入启用文件。浏览器测试使用模拟收藏栏。实机安装和启动需通过验证后才能恢复分发。开发测试使用 Node.js 20 或更新版本。

```powershell
npm ci
npx playwright install chromium
npm test
```
