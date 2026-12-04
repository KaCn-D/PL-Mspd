# Plasticity 对象捕捉快捷入口

以已记录的 Plasticity 26.1.3 for Windows 为目标版本。实机验证前，请在左上角 P 菜单查看 **Current Version**。

## 原生捕捉与扩展边界

右侧 **Snapping → Object Snaps** 显示 Control point、Edge、Curve、Face 和 Axis 五组开关。手册列出的候选点包括曲线端点、中点、中心和交点，边也有端点和中点。端点与中点的独立状态读取和切换缺少可核实的公开入口。  
[Snap 手册](https://doc.plasticity.xyz/plasticity-essentials/plasticity-interface/snap) · [26.1.3 发布前的手册截图](https://github.com/nkallen/plasticity-document/blob/3e46a794d50236cf27e48ebeed8f6bc87fcaaa2b/public/img/object-snap.png)

`object-snap-shortcut.radial.json` 用一个菜单项执行原生 `snaps:toggle-snap`。对象捕捉总开关和各组的实时状态从原生面板查看。官方径向菜单格式公开了命令和静态标签，Blender Bridge 公布的用途是模型数据交换。  
[径向菜单命令表](https://doc.plasticity.xyz/plasticity-essentials/radial-menu#internal-designation-for-the-command) · [Blender Bridge 手册](https://doc.plasticity.xyz/blender/introduction-blender-bridge)

## 导入与验证

1. 从 GitHub 下载 [object-snap-shortcut.radial.json](./object-snap-shortcut.radial.json) 的原始文件，拖入 Plasticity 建模视窗。按 `F` 搜索 **Object Snap Shortcut**，右键为该菜单分配一个空闲快捷键。
2. 记下对象捕捉总开关、五个分组和网格捕捉的原状态。执行菜单中的 **Toggle Object Snapping** 两次。每次检查原生总开关是否翻转，最后核对各分组和网格捕捉的状态，再用 **Line** 和 **Move** 确认原生命令正常。
3. 在空白模型里画一条远离坐标轴的斜线。开启对象捕捉，临时关掉网格捕捉，并在对象捕捉分组里只启用 **Curve**。再次运行 **Line**，分别把鼠标移到斜线的两端和中点附近，记录出现的 **Beginning / End** 与 **Middle** 提示。再关闭 **Curve**，检查这些提示是否一起消失。可用独立的圆和相交曲线复核 **Center** 与 **Intersection**。测试后恢复原设置。

云端检查了 JSON 结构、单一命令绑定和 26.1.3 发布前的官方命令表。径向菜单导入和取点行为待 Windows 实机验证。

需要移除时，在 `%USERPROFILE%\.plasticity\radials` 中删除本次导入的 `object-snap-shortcut.radial.json`。  
[径向菜单导入与移除说明](https://doc.plasticity.xyz/plasticity-essentials/radial-menu)
