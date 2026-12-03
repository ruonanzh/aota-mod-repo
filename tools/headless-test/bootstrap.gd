extends Node

func _ready() -> void:
    var expected := OS.get_environment("AOTA_TEST_HOME").path_join("Library/Application Support/isolated-data")
    if OS.get_user_data_dir().simplify_path().trim_prefix("/private") != expected.trim_prefix("/private"):
        printerr("CHECK FAIL unexpected user data directory")
        get_tree().quit(1)
        return
    printerr("QA Godot user data isolated")
    var probe := load(OS.get_environment("AOTA_TEST_PROBE")) as Script
    if probe == null or not probe.can_instantiate():
        printerr("CHECK FAIL probe did not load")
        get_tree().quit(1)
        return
    var instance = probe.new()
    if not instance is Node:
        printerr("CHECK FAIL probe must extend Node")
        get_tree().quit(1)
        return
    add_child(instance)
