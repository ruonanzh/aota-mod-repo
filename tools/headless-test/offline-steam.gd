# Test-copy autoload: keep the game's offline flags and input setup.
extends "res://src/SteamInit.gd"

func _ready() -> void:
    AstraInput.initialize_input()
    printerr("QA offline Steam autoload active")

func _process(_delta: float) -> void:
    pass
