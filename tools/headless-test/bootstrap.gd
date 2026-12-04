extends Node

func _ready() -> void:
    var expected := OS.get_environment("AOTA_TEST_USER_DIR").replace("\\", "/").simplify_path()
    var actual := OS.get_user_data_dir().replace("\\", "/").simplify_path()
    if OS.get_name() == "macOS":
        if actual.begins_with("/private/"):
            actual = actual.trim_prefix("/private")
        if expected.begins_with("/private/"):
            expected = expected.trim_prefix("/private")
    elif OS.get_name() == "Windows":
        actual = actual.to_lower()
        expected = expected.to_lower()
    if expected.is_empty() or actual != expected:
        printerr("CHECK FAIL expected user data ", expected, ", got ", actual)
        get_tree().quit(1)
        return
    printerr("QA Godot user data path ", OS.get_user_data_dir())
    printerr("QA Godot user data isolated")
    if ProjectSettings.get_setting("steam/initialization/initialize_on_startup", true) or SteamInit.is_steam_running or SteamInit.is_steam_cloud_enabled:
        printerr("CHECK FAIL Steam is active in the offline test")
        get_tree().quit(1)
        return
    printerr("QA Steam offline")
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
