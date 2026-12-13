extends Control

# Pixel lettering stays sharp at the game's logical 640 x 360 resolution.
const COLORS = [Color("ffca55"), Color("67e4ff"), Color("ff89aa")]
const INK = Color("120d1a")
const DIGITS = [
    ["..##.", ".###.", "..##.", "..##.", "..##.", "..##.", ".####"],
    [".###.", "##.##", "...##", "..##.", ".##..", "##...", "#####"],
    ["####.", "...##", "...##", ".###.", "...##", "...##", "####."],
]
const LETTER = ["####.", "##.##", "##.##", "####.", "##...", "##...", "##..."]
const ARROW = ["##.......##", "####...####", ".#########.", "...#####...", "....###....", ".....#....."]
const BOB = [0, 0, 0, 1, 2, 2, 2, 1, 1, 0]
const EXTENT = Vector2(15, 19)

var slot: int
var frame := 0
var anchor: UnitSprite
var native: Control
var original_tint: Color

func _init(index: int):
    slot = index
    name = "Seat%d" % slot
    size = EXTENT
    mouse_filter = MOUSE_FILTER_IGNORE
    hide()

func follow():
    if not is_instance_valid(anchor):
        clear()
        return
    # Camera motion and movement tweens finish after _process. Resolve the
    # head in canvas coordinates immediately before the frame is drawn.
    var transform = anchor.get_global_transform_with_canvas()
    var head = transform * Vector2(0, anchor.visual_top_offset.y)
    position = (head - Vector2(7, 24)).round()

func _process(_delta):
    if visible:
        var next := int(Time.get_ticks_msec() / 100) % BOB.size()
        if next != frame:
            frame = next
            queue_redraw()

func _draw():
    var base = COLORS[slot - 1]
    var tip = Vector2(2, 10 + BOB[frame])
    for outline in [true, false]:
        _pixels(DIGITS[slot - 1], Vector2(1, 1), base, outline)
        _pixels(LETTER, Vector2(8, 1), base, outline)
        _pixels(ARROW, tip, base, outline)

func _pixels(pattern: Array, origin: Vector2, color: Color, outline: bool):
    for row in pattern.size():
        var shade = color
        if row < 2:
            shade = color.lightened(0.54)
        elif row >= pattern.size() - 2:
            shade = color.darkened(0.22)
        for column in pattern[row].length():
            if pattern[row][column] == "#":
                var cell = Rect2(origin + Vector2(column, row), Vector2.ONE)
                if outline:
                    draw_rect(cell.grow(1), INK)
                else:
                    draw_rect(cell, shade)

func place(sprite: UnitSprite, arrow: Control = null):
    if native != arrow:
        clear()
        native = arrow
        if native:
            original_tint = native.self_modulate
            native.self_modulate = Color.TRANSPARENT
    anchor = sprite
    follow()
    show()

func clear():
    if is_instance_valid(native):
        native.self_modulate = original_tint
    native = null
    anchor = null
    hide()

func _exit_tree():
    clear()
