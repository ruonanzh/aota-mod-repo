extends Node

var champion_job: Resource

func _ready() -> void:
    champion_job = load("res://content/champions/gladiator/gladiator_job.tres")
    champion_job.set("base_max_health", 18)
    print("[gladiator_health] base max health = ", champion_job.get("base_max_health"))
