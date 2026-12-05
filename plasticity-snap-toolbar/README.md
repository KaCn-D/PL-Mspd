# Windows Plasticity 对象捕捉工具条

面向 Windows 10/11 x64 上的 Plasticity 26.1.3。工具条贴在建模窗口旁，点击「对象捕捉」会触发你在 Plasticity 内绑定的总开关。实际开关状态在右侧 **Snapping** 查看。

## 安装与启动

1. 下载并安装 **AutoHotkey v2 x64**。已有 AutoHotkey v2 的电脑可直接使用。若不想安装，可以下载官方 ZIP，解压后用其中的 `AutoHotkey64.exe` 打开脚本。 [AutoHotkey 官方下载](https://www.autohotkey.com/)
2. 在 Plasticity 建模视窗按 `F`，搜索 **Toggle object snapping**，右键选择 **Assign Shortcut**。给命令绑定一个空闲的单独功能键，再用键盘按一次，确认右侧 **Snapping → Object snapping** 确实翻转。`F9` 是示例。已被占用时请选择另一个 `F1` 到 `F24` 的键。 [Plasticity 快捷键说明](https://doc.plasticity.xyz/plasticity-essentials/plasticity-interface/command-palette#assign-a-shortcut)
3. 把 [PlasticitySnapToolbar.ahk](./PlasticitySnapToolbar.ahk) 和 [snap-toolbar.example.ini](./snap-toolbar.example.ini) 下载到同一文件夹。复制示例为 `snap-toolbar.ini`，在 `[Shortcut]` 中把 `Key` 改成上一步验证过的键。
4. 用 AutoHotkey v2 双击运行 `.ahk`，回到 Plasticity 建模窗口。工具条出现后，直接点「对象捕捉」。两者都可用普通用户权限运行。

## 停靠与点击

- 默认贴在窗口外侧的右上方。右侧空间不足时尝试窗口上方，再尝试避开系统窗口按钮的非客户区标题栏。最大化、自绘标题栏或屏幕边缘导致没有安全空间时，工具条自动隐藏。恢复窗口尺寸可重新留出停靠空间。
- 在 `snap-toolbar.ini` 的 `[Position]` 中修改 `OffsetX` 和 `OffsetY`，然后退出并重新运行脚本。单位是以 96 DPI 为基准的像素，正值向右或向下。脚本把位置限制在当前可用停靠区域内。
- 工具条用不激活的浮窗显示。点击前核验 Plasticity 的前台建模窗口、原生输入焦点和弹窗状态，并把功能键按下与释放定向发给核验过的窗口句柄。按住 `Ctrl`、`Alt`、`Shift`、`Win` 或已按住所配功能键时跳过本次点击。
- 切出 Plasticity、最小化、遇到原生弹窗或可访问性树中标为对话框的界面时，工具条隐藏。未能读取可用的建模文档和焦点时也隐藏。窗口内自绘弹窗能否被识别，取决于 Plasticity 提供的 Windows UI Automation 信息，需用 26.1.3 实机复核。鼠标停在工具条的托盘图标上可以查看当前停靠提示。

## 退出与移除

右键任务栏通知区域中的 AutoHotkey 图标，选择 **退出对象捕捉工具条**。退出后可删除 `.ahk` 和同目录的两个 `.ini` 文件。需要恢复原键位时，在 Plasticity 的命令面板中手动移除分配给 **Toggle object snapping** 的快捷键。

## Windows 26.1.3 验收

云端完成了 AHK v2 语法树解析，并用模拟 Win32 返回值检查停靠边界、窗口与焦点过滤、配置解析和定向按键消息。Windows 下的界面和快捷键送达结果以实机测试为准。

在左上角 **P → Current Version** 确认版本后，用空白模型验证。以下项目待 Windows 实机验收。

| 场景 | 检查方法与通过条件 |
| --- | --- |
| 点击与焦点 | 先手动按绑定键确认能切换。记录右侧原生总开关的当前值，再分别点工具条两次。每次都应翻转，第二次恢复原值。Plasticity 始终在前台，可接着用原生建模快捷键。 |
| 位置 | 移动、缩放、最大化和还原窗口，检查工具条随窗口重新停靠，且不遮住视窗、侧栏或最小化／最大化／关闭按钮。空间不足时应隐藏。双屏环境可分别测试两个屏幕及不同缩放比例。 |
| 隐藏和按键隔离 | 切到其他应用、最小化 Plasticity、在 Plasticity 内打开原生文件对话框及应用内模态界面。检查工具条隐藏，切换期间点击原位置不会触发开关或向当前窗口误发按键。返回原模型后核对总开关维持测试前的值。 |
| 退出与恢复 | 从托盘退出脚本并重启 Plasticity。检查工具条已消失，`Line`、`Move` 与手动绑定的捕捉快捷键可正常使用。 |
