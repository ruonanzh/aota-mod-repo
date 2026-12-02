extends Node

var champion_job: Resource

func _ready() -> void:
    champion_job = load("res://content/champions/butcher/butcher_job.tres")
    champion_job.set("base_max_health", 12)
    print("[butcher_health] base max health = ", champion_job.get("base_max_health"))
