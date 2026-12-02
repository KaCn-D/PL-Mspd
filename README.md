# PL-Mspd 紧固件生成器

在 Plasticity 建模窗口点击「紧固件」，设置规格后选择「生成到当前文档」。插件后台生成临时 STEP，通过一个 Plasticity 导入命令追加实体，并在本次操作结束后清理临时文件。

功能范围参考 Rhino 的 BoltGen，包括多种头部及驱动槽、实体螺纹、螺母和内螺纹刀具。CAD 几何使用 build123d 及 bd_warehouse（OpenCascade）。 [McNeel 的 BoltGen 介绍](https://blog.jp.rhino3d.com/2013/05/boltgen.html) · [内螺纹刀具与螺母功能](https://blog.jp.rhino3d.com/2013/06/boltgen-171.html) · [bd_warehouse 紧固件文档](https://bd-warehouse.readthedocs.io/en/latest/fastener.html)

## 在 Plasticity 中使用

本版适配 **Windows 版 Plasticity 26.1.3**，使用同仓库装配插件采用的本地会话接入方式。安装 64 位 Python 3.12 和 Node.js 22 或更新版本，下载本分支。 [PlasticityMCP 26.1.3 接入说明](https://github.com/ozymandi/PlasticityMCP/tree/5171cd6)

1. 如果已准备好装配插件使用的 PlasticityMCP，可复用其 `mcp-server\dist\index.js`。首次准备时，在单独目录克隆 PlasticityMCP 并构建。

   ```powershell
   git clone https://github.com/ozymandi/PlasticityMCP.git
   git -C PlasticityMCP checkout 5171cd6
   cd PlasticityMCP\mcp-server
   npm ci
   npm run build
   ```

2. 保存并关闭普通模式启动的 Plasticity。打开本分支所在目录的 PowerShell，将以下路径换成实际位置并运行。第一次启动会创建 `.venv` 并安装几何依赖。

   ```powershell
   .\Start-Fasteners-In-Plasticity.cmd --mcp "D:\PlasticityMCP\mcp-server\dist\index.js" --exe "E:\Plasticity\app-26.1.3\Plasticity.exe"
   ```

   如果已用 PlasticityMCP 启动 Plasticity，直接运行 `.\Start-Fasteners-In-Plasticity.cmd` 即可接入。发现多个建模窗口时，使用 `--target <窗口 ID>` 选择目标窗口。

3. 保持启动终端运行。在 Plasticity 窗口右下角点 **「紧固件」**，选类型、规格和长度，再点 **「生成到当前文档」**。默认是 M6 × 20 内六角圆柱头。导入成功后，可用 Plasticity 的 `Ctrl+Z` 撤销此次追加。
4. 在面板内点「关闭插件」结束本次接入。生成期间切换文档或修改建模历史时，插件会提示在目标文档重新生成。

## 独立生成器

1. 安装 64 位 Python 3.12，保留 Python Launcher 和 Tcl/Tk。下载并解压分支，或用 Git 检出分支。
2. 双击 `Start-Fasteners.cmd`。首次运行会创建项目内的 `.venv` 并从 PyPI 安装几何依赖。
3. 默认选择 **M6 × 20 内六角圆柱头**。点击「生成 STEP…」并保存。
4. 点击「复制路径」，在 Plasticity 的 P 菜单选「导入/追加」并粘贴路径。也可以将 STEP 从资源管理器拖入视口。导入后使用移动、旋转或 Place 定位。在 Plasticity 26.2 的 Assets 面板中，可将常用规格保存为资产，随后在视口中拖放。 [Place 手册](https://plasticity-document-revisions.vercel.app/common/place) · [Assets 手册](https://plasticity-document-revisions.vercel.app/plasticity-essentials/plasticity-interface/assets)

## 零件与参数

| 类型 | 支持内容 |
| --- | --- |
| 螺钉和螺栓 | 外六角全牙和半牙、内六角圆柱头、内六角半圆头、内六角和十字沉头、十字/一字/内梅花盘头、无头紧定螺钉 |
| 螺母和垫圈 | ISO 4032 六角螺母、ISO 7089 平垫圈 |
| 螺纹杆 | 公制、部分 UNC、自定义公称直径和螺距 |
| 内螺纹和光孔刀具 | 与规格对应的独立实体，用于在 Plasticity 中做布尔差集 |

- 公制粗牙覆盖 **M2–M12 的常用规格**。每种头型的可用范围随尺寸表变化。部分 UNC 规格用于内六角圆柱头、螺纹杆和刀具。所有长度输入及 STEP 输出均采用 **mm**。
- 螺钉、螺纹杆、螺母可选真实螺旋牙或简化实体。真实螺旋牙支持右旋和左旋。螺母的简化孔采用公称直径。
- 圆柱头、外六角及盘头输入头下长度。沉头输入从头顶到杆端的总长。杆部及刀具沿 **−Z** 从装配基准延伸。螺母和垫圈的底面为 Z=0，实体向 **+Z** 延伸。
- 刀具的径向补偿按单边输入。M6 加 **0.15 mm** 径向补偿，刀具公称大径为 **6.30 mm**。将刀具定位到待加工孔的轴线，用 Difference 从目标实体中减去刀具。通孔时使刀具两端穿过目标材料。
- STEP 保存几何及零件名，具体名称显示由导入端决定。调整规格后可重新生成。实体采用名义尺寸，实际装配间隙需结合公差等级和试打样件确定。

## 命令行

```powershell
.\.venv\Scripts\python.exe -m pl_fasteners list
.\.venv\Scripts\python.exe -m pl_fasteners generate --kind socket-cap --size M6 --length 20
.\.venv\Scripts\python.exe -m pl_fasteners generate --kind hex-nut --size M6 --detail smooth
.\.venv\Scripts\python.exe -m pl_fasteners generate --kind thread-cutter --size M6 --length 12 --allowance 0.15
.\.venv\Scripts\python.exe -m pl_fasteners generate --kind thread-rod --size custom --diameter 7 --pitch 1.25 --length 16 --hand left
```

默认写入 `out/`。用 `--output` 选择路径，用 `--overwrite` 覆盖已有文件。桌面窗口会在生成前询问是否覆盖。

## 开发与验收

| 位置 | 职责 |
| --- | --- |
| `pl_fasteners/catalog.py` | 零件类型、尺寸、参数校验、文件命名 |
| `pl_fasteners/geometry.py` | 几何构造、合并和校验封闭实体、STEP 写出 |
| `pl_fasteners/plasticity_worker.py` | 将同一规格表及几何生成接口提供给应用内命令 |
| `plasticity_fasteners/` | 窗口连接、参数面板、原生导入命令、后台调度 |
| `pl_fasteners/gui.py` | 独立桌面生成窗口 |
| `pl_fasteners/__main__.py` | 命令行入口 |
| `tests/`、`plasticity_fasteners/test/` | 几何、STEP 回读、当前文档追加和错误恢复检查 |

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
node --test plasticity_fasteners/test/host.test.mjs
```

云端验证覆盖 10 项几何与 STEP 测试、5 项宿主适配测试，以及 Chromium 模拟宿主中的按钮、生成、追加、撤销和临时文件清理。模拟流程生成的 M6 × 20 实体已用独立 CAD 读取器回读。

Windows 实机验收使用默认 M6 × 20 圆柱头。点击「生成到当前文档」后，确认当前模型新增一个 Solid，头下长度为 20 mm。按一次 `Ctrl+Z`，确认只撤销此次追加。孔加工可生成 M6 内螺纹刀具，对试块执行 Difference 并观察剖面。
