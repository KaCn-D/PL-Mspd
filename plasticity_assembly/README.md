# Plasticity 装配插件 v0.1

装配面板直接在 Plasticity 建模窗口内打开。在同一个视窗选择两个实体的面或边，应用配合，让 Plasticity 移动原生实体。配合记录可以保存并重新打开。

首个适配目标为 **Windows 与 Plasticity 26.1.3**。面板依赖版本专用的内部场景接口。启动入口检查版本和接口，未通过检查时提示原因。Linux 云端验证使用模拟场景，Windows 真机联调仍待完成。

## 启动

1. 安装 [Node.js 22 或更新版本](https://nodejs.org/)。下载本仓库的 `feature/plasticity-assembly` 分支。插件目录可直接运行，无需在该目录安装 npm 依赖。
2. 获取 Windows 版 [PlasticityMCP](https://github.com/ozymandi/PlasticityMCP)。本适配以其 `5171cd6` 版本的启动器和本地接口为依据。在该仓库的 `mcp-server` 目录运行 `npm ci` 和 `npm run build`，得到 `dist/index.js`。
3. 保存并关闭正在普通模式运行的 Plasticity。在本仓库的 `plasticity_assembly` 目录运行下列命令，按实际位置修改路径。Plasticity 启动后，面板出现在建模窗口右上侧。

```powershell
node .\attach.mjs --mcp "D:\PlasticityMCP\mcp-server\dist\index.js" --exe "E:\Plasticity\app-26.1.3\Plasticity.exe"
```

已用 PlasticityMCP 启动的会话可直接执行 `node .\attach.mjs`。同时打开多个建模窗口时，启动器会列出窗口 ID，用 `--target <窗口 ID>` 指定窗口。面板载入后即可关闭 PowerShell。关闭 Plasticity 会结束该本地调试会话。以后普通启动即可回到常规建模界面。

## 建立配合

1. 在 Plasticity 中打开带有两个或以上独立闭合实体的 `.plasticity` 模型。
2. 选择配合类型。单独选择基准要素，点击「捕获基准参照」。再单独选择另一个实体上的要素，点击「捕获移动参照」。基准参照来自定位目标，移动参照来自被装配件。
3. 设置偏移或调整方向，点击「应用配合」。首项配合自动把基准实体设为固定基准。也可在实体选择模式下选取整个实体，使用「固定 / 解除所选实体」标记装配求解的基准。
4. 在列表选择已有配合以编辑，或者选择「新建配合」添加另一个零件。点击「重算装配」按基准到移动件的顺序更新。
5. 在 Plasticity 保存当前模型，再点击「导出配合…」保存同名 `.assembly.json`。恢复时先打开对应模型，再在面板中打开配合文件。恢复时会核对模型路径、实体和参照几何。

| 类型 | 参照 | 定位效果 |
| --- | --- | --- |
| 平面贴合 / 距离 | 两个平面 | 平面法向默认相对。偏移 `0` 为贴合，正值沿基准面法向。保留面内位置。 |
| 圆边同轴 | 两条圆边 | 令两条轴线重合，保留移动圆心在基准轴上的投影位置。 |
| 圆边插入 | 两条圆边 | 令轴线重合，同时用圆心基准限定轴向位置。可设置轴向偏移，例如用孔口和轴肩圆边定位。 |

固定基准用于插件求解。当前求解支持一个移动零件由一个配合驱动、沿装配树重算，以及检查重复驱动和循环。通过一个「圆边插入」即可实现轴孔同轴加轴向定位。用 Plasticity 原生命令改动或撤销后，失效参照会在重算时提示，可在列表中编辑该配合并重新捕获。若同名模型被移动到别处或实体标识变化，重新捕获参照并导出新版配合文件。

## 验证

在 `plasticity_assembly` 目录执行 `npm test`，验证定位几何、单位、配合顺序、引用变化、防止误写和面板接入。Windows 真机可使用以下案例验收。

| 案例 | 操作 | 验收结果 |
| --- | --- | --- |
| 平面定位 | 选基座顶面和一个错位零件的底面，设置 3 mm 偏移 | 基准不动，两面法向相对，测得面间距 3 mm |
| 同轴与插入 | 选轴孔圆口和轴肩圆边，分别试同轴、插入 | 同轴时轴线重合。插入时轴向位置也受圆心和偏移确定 |
| 多零件和撤销 | 建立 A→B、B→C，在面板更改 A→B 的距离并应用 | B 和 C 随配合更新。核对 Plasticity 原生撤销能否一次恢复此次变换 |
| 关闭重开 | 保存 `.plasticity`，导出配合，关闭后打开相同文件和配合 | 找回零件和配合参照，重算位置一致 |

## 方案依据

Plasticity 26.2 的 Studio 约束主要用于曲线和曲面的编辑，手册注明约束仅在当前会话有效。官方 Blender Bridge 传输网格。调研中未找到能直接在 Plasticity 管理和重算零件配合的现成插件。[Plasticity 约束说明](https://plasticity-document-revisions.vercel.app/plasticity-essentials/constraint-system) · [Blender Bridge](https://plasticity-document-revisions.vercel.app/blender/introduction-blender-bridge)

Windows PlasticityMCP 的项目文档和源代码提供了 26.1.3 的场景选择、几何读取和变换接口参考。它作为可选的独立启动依赖，插件面板、装配求解和配合数据管理均在 Plasticity 渲染窗口内执行。[Windows PlasticityMCP](https://github.com/ozymandi/PlasticityMCP)
