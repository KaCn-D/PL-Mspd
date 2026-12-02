# Plasticity 收藏栏拖拽排序

适配 Windows 版 **Plasticity 26.1.3**。在 `F` 命令搜索框下方，按住原生收藏图标并拖到插入标记处，松手即可排到指定位置。点击图标仍执行对应命令，右键可使用原生收藏菜单。

## 首次安装

Plasticity 手册提供了径向菜单 JSON 的拖入入口。安装包中的文件导入入口接收模型和配置，因此本插件通过一次性准备本机安装目录来支持拖入启用。安装器会核对 26.1.3 的窗口入口并保存原始文件。[命令收藏说明](https://plasticity-document-revisions.vercel.app/plasticity-essentials/plasticity-interface/command-palette#add-to-favorites) · [径向菜单导入说明](https://plasticity-document-revisions.vercel.app/plasticity-essentials/radial-menu)

1. 下载并解压分支。保存工作并关闭 Plasticity。
2. 打开 `plasticity_favorites` 文件夹，双击 `Install-Favorites-Reorder.cmd`。按提示粘贴 `Plasticity.exe` 的完整路径，例如 `E:\Plasticity\app-26.1.3\Plasticity.exe`。
3. 看到 `Drop support is ready` 后正常打开 Plasticity，把 `Enable-Favorites-Reorder.plfavorites.json` 拖进视口。看到启用提示后按 `F`，拖动收藏图标。

以后每次重新打开 Plasticity，把同一个启用文件拖入建模窗口一次。`F` 面板关闭再打开时会继续使用启用后的排序。多窗口使用时，可在需要排序的窗口各启用一次。

## 排序规则

- 支持在同一行或跨行插入。按 `Esc` 或在收藏区外松手可取消本次拖动。
- 新收藏追加在已排序图标之后。取消收藏后，该图标会按 Plasticity 的操作从收藏栏移除。
- 每次有效拖动完成后，顺序写入 `%USERPROFILE%\.plasticity\pl-mspd-favorites-order.json`。

## 检查与恢复

用 `F` 搜索并收藏至少三个命令，例如 `Box`、`Line` 和 `Fillet`。将最左图标移到最右，确认拖动结束时没有执行命令，随后单击、右击各验证一次。退出并重新打开 Plasticity，再拖入启用文件，核对排序。最后拖入一个常用 STEP 文件，验证正常导入。

若需要恢复安装前的窗口入口，关闭 Plasticity，在本文件夹运行以下命令，并替换实际安装路径。

```powershell
.\Install-Favorites-Reorder.cmd -Remove -PlasticityExe "E:\Plasticity\app-26.1.3\Plasticity.exe"
```

若要清除自定义顺序，关闭 Plasticity 后删除 `%USERPROFILE%\.plasticity\pl-mspd-favorites-order.json`。安装器报告版本或入口文件不匹配时，核对 `Plasticity.exe` 的版本和路径。

## 开发验证

`favorites-reorder.js` 包含收藏区识别、拖拽和顺序读写。`Install-Favorites-Reorder.ps1` 管理窗口入口的安装和回退。`Enable-Favorites-Reorder.plfavorites.json` 是启用文件。开发测试使用 Node.js 20 或更新版本。

```powershell
npm ci
npx playwright install chromium
npm test
```

浏览器测试使用与 26.1.3 收藏网格结构对应的模拟界面，覆盖文件拖入、排序、点击和右键、重开后的恢复、跨行、取消及保存失败重试。安装和恢复用官方 26.1.3 Windows 安装包中的窗口入口文件验证。原生收藏栏的 Windows 实机验证仍待完成。[26.1.3 安装包](https://github.com/nkallen/plasticity/releases/tag/v26.1.3)
