#Requires AutoHotkey v2.0
#SingleInstance Force

try {
    if A_PtrSize != 8
        throw Error("请使用 64 位 AutoHotkey v2 运行工具条。")
    ; Keep window, monitor and DWM rectangles in physical screen pixels.
    if !DllCall("User32\SetThreadDpiAwarenessContext", "Ptr", -4, "Ptr")
        throw Error("无法初始化每显示器 DPI 感知。")
    SnapToolbar(ReadConfiguration(A_ScriptDir "\snap-toolbar.ini"))
} catch as problem {
    MsgBox(problem.Message, "Plasticity 对象捕捉工具条", "Icon!")
    ExitApp()
}

class SnapToolbar {
    __New(config) {
        this.config := config
        this.accessibility := ModelingViewCheck()
        this.target := 0
        this.placement := 0
        this.hint := ""

        ; The label has no SS_NOTIFY style, so double-clicks do not copy text.
        this.window := Gui("+AlwaysOnTop -Caption +ToolWindow +E0x08000000 -DPIScale",
            "Plasticity 对象捕捉工具条")
        this.window.MarginX := 0
        this.window.MarginY := 0
        this.window.BackColor := "253447"
        this.window.SetFont("s9 w600 cF1F6FF", "Microsoft YaHei UI")
        this.label := this.window.AddText("x0 y0 w1 h1 Center +0x200", "对象捕捉")
        OnMessage(0x0021, ObjBindMethod(this, "MouseActivate"))
        queueClick := ObjBindMethod(this, "QueueClick")
        OnMessage(0x0201, queueClick) ; WM_LBUTTONDOWN
        OnMessage(0x0203, queueClick) ; WM_LBUTTONDBLCLK, also a second press.

        A_TrayMenu.Delete()
        A_TrayMenu.Add("退出对象捕捉工具条", (*) => ExitApp())
        this.SetHint("等待 Plasticity 建模窗口")
        SetTimer(ObjBindMethod(this, "FollowWindow"), 125)
    }

    MouseActivate(wParam, lParam, message, hwnd) {
        if hwnd = this.window.Hwnd || hwnd = this.label.Hwnd
            return 3 ; MA_NOACTIVATE, deliver the mouse click without activation.
    }

    QueueClick(wParam, lParam, message, hwnd) {
        if hwnd != this.window.Hwnd && hwnd != this.label.Hwnd
            return
        target := this.target
        if target && target.Window = DllCall("User32\GetForegroundWindow", "Ptr")
            SetTimer(ObjBindMethod(this, "Click", target), -1)
        return 0
    }

    FollowWindow() {
        Critical("On")
        try {
            target := ReadModelWindow()
            if !target
                return this.Hide()
            placement := FindPlacement(target.Window, this.config)
            if !placement
                return this.Hide("当前窗口没有可用的停靠空间")
            if !this.accessibility.IsReady(target.Window)
                return this.Hide("建模视图或弹窗状态无法通过检查")

            ; UI Automation may take time. Recheck the foreground before showing.
            if !SameWindow(target, ReadModelWindow())
                return this.Hide()

            last := this.placement
            if !last || last.X != placement.X || last.Y != placement.Y
                || last.Width != placement.Width || last.Height != placement.Height {
                this.label.Move(0, 0, placement.Width, placement.Height)
                ; HWND_TOPMOST | SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_NOOWNERZORDER.
                if !DllCall("User32\SetWindowPos", "Ptr", this.window.Hwnd, "Ptr", -1,
                    "Int", placement.X, "Int", placement.Y, "Int", placement.Width,
                    "Int", placement.Height, "UInt", 0x0250, "Int")
                    return this.Hide()
                this.placement := placement
            }
            this.target := target
            this.SetHint("已停靠到建模窗口")
        } catch {
            this.Hide("暂时无法读取建模窗口")
        }
    }

    Hide(hint := "等待可用的 Plasticity 建模窗口") {
        this.target := 0
        if this.placement {
            this.window.Hide()
            this.placement := 0
        }
        this.SetHint(hint)
    }

    SetHint(hint) {
        if this.hint != hint {
            A_IconTip := "Plasticity 对象捕捉工具条`n" hint
            this.hint := hint
        }
    }

    Click(shownTarget) {
        Critical("On")
        try {
            if !SameWindow(shownTarget, this.target)
                return
            before := ReadModelWindow()
            if !SameWindow(shownTarget, before) || before.Busy || !this.accessibility.IsReady(before.Window)
                return this.Hide()

            if HasPressedKey(this.config.VirtualKey)
                return

            ; Pin both messages to the verified keyboard-focus HWND. An Alt+Tab
            ; after this check cannot redirect them to the new foreground window.
            current := ReadModelWindow()
            if !SameWindow(before, current) || current.Focus != before.Focus
                || current.Busy || HasPressedKey(this.config.VirtualKey)
                || current.Window != DllCall("User32\GetForegroundWindow", "Ptr")
                return this.Hide()

            if !PostFunctionKey(current.Focus, this.config)
                this.Hide()
        } catch {
            this.Hide()
        }
    }
}

ReadConfiguration(path) {
    if !FileExist(path)
        throw Error("请将 snap-toolbar.example.ini 另存为 snap-toolbar.ini，并填写已在 Plasticity 内验证的快捷键。")
    key := StrUpper(Trim(IniRead(path, "Shortcut", "Key", "")))
    if !RegExMatch(key, "^F([1-9]|1[0-9]|2[0-4])$", &keyNumber)
        throw Error("[Shortcut] 的 Key 需要是一个功能键（F1–F24），例如 F9。")

    offsetX := Trim(IniRead(path, "Position", "OffsetX", "0"))
    offsetY := Trim(IniRead(path, "Position", "OffsetY", "0"))
    if !RegExMatch(offsetX, "^[+-]?[0-9]{1,4}$") || !RegExMatch(offsetY, "^[+-]?[0-9]{1,4}$")
        throw Error("[Position] 的 OffsetX 和 OffsetY 需要是整数。")

    virtualKey := 0x6F + Integer(keyNumber[1]) ; VK_F1 is 0x70.
    scanCode := DllCall("User32\MapVirtualKeyW", "UInt", virtualKey, "UInt", 0, "UInt")
    if !scanCode
        throw Error("Windows 无法映射所选功能键。请选择另一个空闲功能键。")
    return {VirtualKey: virtualKey, KeyDownParam: (scanCode << 16) | 1,
        OffsetX: Integer(offsetX), OffsetY: Integer(offsetY)}
}

ReadModelWindow() {
    static GW_OWNER := 4, GW_ENABLEDPOPUP := 6, GA_ROOT := 2
    static modelFrameStyles := 0x00070000 ; Sizing frame, minimize and maximize boxes.
    hwnd := DllCall("User32\GetForegroundWindow", "Ptr")
    if !hwnd || DllCall("User32\IsIconic", "Ptr", hwnd, "Int")
        || !DllCall("User32\IsWindowVisible", "Ptr", hwnd, "Int")
        || !DllCall("User32\IsWindowEnabled", "Ptr", hwnd, "Int")
        || DllCall("User32\GetWindow", "Ptr", hwnd, "UInt", GW_OWNER, "Ptr")
        return 0
    if StrLower(WinGetProcessName(hwnd)) != "plasticity.exe" || WinGetClass(hwnd) != "Chrome_WidgetWin_1"
        || (WinGetStyle(hwnd) & modelFrameStyles) != modelFrameStyles
        return 0

    popup := DllCall("User32\GetWindow", "Ptr", hwnd, "UInt", GW_ENABLEDPOPUP, "Ptr")
    if popup && popup != hwnd && DllCall("User32\IsWindowVisible", "Ptr", popup, "Int")
        return 0

    threadId := DllCall("User32\GetWindowThreadProcessId", "Ptr", hwnd, "UInt*", &pid := 0, "UInt")
    ; GUITHREADINFO begins with two DWORDs, then six HWNDs and a RECT.
    info := Buffer(8 + 6 * A_PtrSize + 16, 0)
    NumPut("UInt", info.Size, info)
    if !threadId || !pid || !DllCall("User32\GetGUIThreadInfo", "UInt", threadId, "Ptr", info, "Int")
        return 0
    flags := NumGet(info, 4, "UInt")
    focus := NumGet(info, 8 + A_PtrSize, "Ptr")
    if (flags & 0x1C) || NumGet(info, 8, "Ptr") != hwnd || !focus
        || DllCall("User32\GetAncestor", "Ptr", focus, "UInt", GA_ROOT, "Ptr") != hwnd
        || !DllCall("User32\IsWindowEnabled", "Ptr", focus, "Int")
        return 0

    focusThread := DllCall("User32\GetWindowThreadProcessId", "Ptr", focus,
        "UInt*", &focusPid := 0, "UInt")
    if !focusThread || focusPid != pid || (focus != hwnd && WinGetClass(focus) != "Chrome_RenderWidgetHostHWND")
        || hwnd != DllCall("User32\GetForegroundWindow", "Ptr")
        return 0
    return {Window: hwnd, ProcessId: pid, ThreadId: threadId, Focus: focus,
        Busy: (flags & 0x02) || NumGet(info, 8 + 2 * A_PtrSize, "Ptr")}
}

SameWindow(first, second) {
    return first && second && first.Window = second.Window && first.ProcessId = second.ProcessId
        && first.ThreadId = second.ThreadId
}

HasPressedKey(virtualKey) {
    for key in [0x10, 0x11, 0x12, 0x5B, 0x5C, virtualKey] {
        if DllCall("User32\GetAsyncKeyState", "Int", key, "Short") & 0x8000
            return true
    }
    return false
}

PostFunctionKey(recipient, config) {
    down := DllCall("User32\PostMessageW", "Ptr", recipient, "UInt", 0x0100,
        "UPtr", config.VirtualKey, "Ptr", config.KeyDownParam, "Int")
    return down && DllCall("User32\PostMessageW", "Ptr", recipient, "UInt", 0x0101,
        "UPtr", config.VirtualKey, "Ptr", config.KeyDownParam | 0xC0000000, "Int")
}

class ModelingViewCheck {
    __New() {
        ; CUIAutomation8 / IUIAutomation2, using the Windows accessibility provider.
        this.client := ComObject("{E22AD333-B25F-460C-83D0-0581107395C9}",
            "{34723AFF-0C9D-49D0-9896-7AB52DF8CD8A}")
        ComCall(61, this.client, "UInt", 150) ; put_ConnectionTimeout
        ComCall(63, this.client, "UInt", 150) ; put_TransactionTimeout

        visible := this.PropertyCondition(30022, 11, false) ; IsOffscreen
        document := this.PropertyCondition(30003, 3, 50030) ; ControlType: Document
        this.document := this.Combine(25, visible, document) ; CreateAndCondition

        dialog := this.PropertyCondition(30174, 11, true) ; IsDialog
        modal := this.PropertyCondition(30077, 11, true) ; WindowIsModal
        dialogRole := this.PropertyCondition(30101, 8, "dialog") ; AriaRole
        alertRole := this.PropertyCondition(30101, 8, "alertdialog")
        dialog := this.Combine(28, dialog, modal) ; CreateOrCondition
        dialog := this.Combine(28, dialog, dialogRole)
        dialog := this.Combine(28, dialog, alertRole)
        this.dialog := this.Combine(25, visible, dialog)
    }

    IsReady(hwnd) {
        ComCall(6, this.client, "Ptr", hwnd, "Ptr*", &element := 0) ; ElementFromHandle
        if !element
            return false
        root := ComValue(13, element) ; VT_UNKNOWN, owns the returned COM reference.
        if !this.HasElement(root, 4, this.document) || this.HasElement(root, 7, this.dialog)
            return false

        ComCall(8, this.client, "Ptr*", &focus := 0) ; GetFocusedElement
        if !focus
            return false
        focusedElement := ComValue(13, focus)
        ComCall(21, focusedElement, "Int*", &controlType := 0) ; get_CurrentControlType
        ; Don't send to editors, list selectors, menus or native automation windows.
        switch controlType {
            case 0, 50003, 50004, 50008, 50009, 50010, 50011, 50032:
                return false
            default:
                return true
        }
    }

    HasElement(root, scope, condition) {
        ComCall(5, root, "Int", scope, "Ptr", condition, "Ptr*", &match := 0) ; FindFirst
        if !match
            return false
        ObjRelease(match)
        return true
    }

    PropertyCondition(propertyId, variantType, value) {
        ; On x64, the ABI passes the by-value 24-byte VARIANT by address.
        variant := Buffer(24, 0)
        NumPut("UShort", variantType, variant)
        stringPointer := 0
        switch variantType {
            case 3: NumPut("Int", value, variant, 8) ; VT_I4
            case 11: NumPut("Short", value ? -1 : 0, variant, 8) ; VT_BOOL
            case 8:
                stringPointer := DllCall("OleAut32\SysAllocString", "Str", value, "Ptr")
                if !stringPointer
                    throw Error("无法初始化模态弹窗检查。")
                NumPut("Ptr", stringPointer, variant, 8) ; VT_BSTR
        }
        try {
            ComCall(23, this.client, "Int", propertyId, "Ptr", variant,
                "Ptr*", &condition := 0) ; CreatePropertyCondition
            if !condition
                throw Error("无法初始化界面状态检查。")
            return ComValue(13, condition)
        } finally {
            if stringPointer
                DllCall("OleAut32\SysFreeString", "Ptr", stringPointer)
        }
    }

    Combine(method, left, right) {
        ComCall(method, this.client, "Ptr", left, "Ptr", right, "Ptr*", &condition := 0)
        if !condition
            throw Error("无法初始化界面状态检查。")
        return ComValue(13, condition)
    }
}

FindPlacement(hwnd, config) {
    monitor := DllCall("User32\MonitorFromWindow", "Ptr", hwnd, "UInt", 2, "Ptr")
    monitorInfo := Buffer(40, 0)
    NumPut("UInt", monitorInfo.Size, monitorInfo)
    if !monitor || !DllCall("User32\GetMonitorInfoW", "Ptr", monitor, "Ptr", monitorInfo, "Int")
        return 0
    work := Rectangle(monitorInfo, 20)

    windowInfo := Buffer(60, 0)
    NumPut("UInt", windowInfo.Size, windowInfo)
    if !DllCall("User32\GetWindowInfo", "Ptr", hwnd, "Ptr", windowInfo, "Int")
        return 0
    outer := Rectangle(windowInfo, 4)
    client := Rectangle(windowInfo, 20)
    visibleFrame := Buffer(16, 0)
    ; DWMWA_EXTENDED_FRAME_BOUNDS leaves out the invisible resize border.
    frame := DllCall("Dwmapi\DwmGetWindowAttribute", "Ptr", hwnd, "UInt", 9,
        "Ptr", visibleFrame, "UInt", visibleFrame.Size, "Int") = 0 ? Rectangle(visibleFrame) : outer

    dpi := DllCall("User32\GetDpiForWindow", "Ptr", hwnd, "UInt")
    if !dpi
        return 0
    scale := dpi / 96
    fontScale := Max(dpi, A_ScreenDPI) / 96
    width := Round(100 * fontScale)
    height := Round(22 * fontScale)
    gap := Round(4 * scale)
    dx := Round(config.OffsetX * scale)
    dy := Round(config.OffsetY * scale)

    right := {Left: Max(work.Left, Max(frame.Right, client.Right) + gap), Top: work.Top,
        Right: work.Right, Bottom: work.Bottom}
    result := FitPlacement(right, width, height, right.Left + dx, frame.Top + dy)
    if result
        return result

    above := {Left: work.Left, Top: work.Top, Right: work.Right,
        Bottom: Min(work.Bottom, Min(frame.Top, client.Top) - gap)}
    result := FitPlacement(above, width, height, frame.Right - width + dx, above.Bottom - height + dy)
    if result
        return result

    ; With a maximized framed window, use a measurable non-client caption strip.
    ; A custom title bar belongs to the client area, so it is not a candidate.
    titleInfo := Buffer(44, 0)
    NumPut("UInt", titleInfo.Size, titleInfo)
    captionButtons := Buffer(16, 0)
    if (NumGet(windowInfo, 36, "UInt") & 0x00C00000) != 0x00C00000
        || !DllCall("User32\GetTitleBarInfo", "Ptr", hwnd, "Ptr", titleInfo, "Int")
        || (NumGet(titleInfo, 20, "UInt") & 0x00018000)
        || DllCall("Dwmapi\DwmGetWindowAttribute", "Ptr", hwnd, "UInt", 5,
            "Ptr", captionButtons, "UInt", captionButtons.Size, "Int") != 0
        return 0

    title := Rectangle(titleInfo, 4)
    buttons := Rectangle(captionButtons)
    if buttons.Right <= buttons.Left || buttons.Bottom <= buttons.Top
        return 0
    title.Left := Max(title.Left + gap, work.Left, frame.Left)
    title.Top := Max(title.Top, work.Top, frame.Top)
    title.Right := Min(title.Right, frame.Right, work.Right, outer.Left + buttons.Left - gap)
    title.Bottom := Min(title.Bottom, work.Bottom, client.Top)
    return FitPlacement(title, width, height, title.Right - width + dx,
        title.Top + (title.Bottom - title.Top - height) // 2 + dy)
}

Rectangle(buffer, offset := 0) {
    return {Left: NumGet(buffer, offset, "Int"), Top: NumGet(buffer, offset + 4, "Int"),
        Right: NumGet(buffer, offset + 8, "Int"), Bottom: NumGet(buffer, offset + 12, "Int")}
}

FitPlacement(area, width, height, x, y) {
    if area.Right - area.Left < width || area.Bottom - area.Top < height
        return 0
    return {X: Min(Max(Round(x), area.Left), area.Right - width),
        Y: Min(Max(Round(y), area.Top), area.Bottom - height), Width: width, Height: height}
}
