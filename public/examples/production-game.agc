{
  "format": "agc-project",
  "version": 5,
  "presentation": {
    "lighting": "studio",
    "exposure": 1.05,
    "background": "light"
  },
  "gameplay": [
    {
      "id": "e516ef79-b10b-4fa4-9c99-09d3b89a1169",
      "name": "Trigger 1",
      "type": "trigger",
      "position": [
        -3,
        1.04,
        0
      ],
      "size": [
        2,
        2,
        2
      ],
      "enabled": true,
      "rules": [
        {
          "event": "enter",
          "action": {
            "type": "showMessage",
            "text": "You found the exit"
          }
        }
      ]
    },
    {
      "id": "0db380e4-3599-4862-b4d4-9a06783d61bc",
      "name": "Goal 2",
      "type": "goal",
      "position": [
        -3,
        1.04,
        0
      ],
      "size": [
        2,
        2,
        2
      ],
      "enabled": true,
      "rules": [],
      "requireAll": true
    },
    {
      "id": "a18a2b43-9dc6-46f4-bff1-a4c837e9eb83",
      "name": "Collectible 3",
      "type": "collectible",
      "position": [
        -3,
        0.74,
        -2
      ],
      "size": [
        0.5,
        0.5,
        0.5
      ],
      "enabled": true,
      "rules": [
        {
          "event": "collected",
          "action": {
            "type": "completeObjective",
            "objective": "Token found"
          }
        }
      ]
    }
  ],
  "walk": {
    "slope": 40,
    "stepHeight": 0.2,
    "minArea": 0.1,
    "spawnMode": "manual",
    "spawn": [
      -3,
      0.04,
      0
    ]
  },
  "objects": [
    {
      "id": "7ecbbc82-78a0-4ce0-9964-864e0187195d",
      "name": "generated-scan",
      "kind": "model",
      "bodyType": "static",
      "collider": "box",
      "transform": {
        "position": [
          0,
          -2,
          0
        ],
        "quaternion": [
          0,
          0,
          0,
          1
        ],
        "scale": [
          1,
          1,
          1
        ]
      },
      "initial": {
        "position": [
          0,
          -2,
          0
        ],
        "quaternion": [
          0,
          0,
          0,
          1
        ],
        "scale": [
          1,
          1,
          1
        ]
      },
      "cleanup": {
        "algorithm": 1,
        "preset": null,
        "autoTune": true,
        "mode": "original",
        "auto": false,
        "offset": [
          0,
          0,
          0
        ],
        "crop": null,
        "crops": [],
        "optimization": {
          "target": 200000,
          "error": 0.001
        },
        "proxy": {
          "enabled": true,
          "target": 20000,
          "error": 0.01
        }
      },
      "source": {
        "fileName": "generated-scan.glb",
        "byteLength": 608,
        "sha256": "24722368e38f349e3e9c93fc28ffa3198cfd5bc9ec24e921632c8d93bc56d13d"
      }
    }
  ],
  "editor": {
    "selectedId": null,
    "tool": "select",
    "collidersVisible": false,
    "camera": {
      "position": [
        17.099999999999998,
        14.040000000000003,
        22.799999999999997
      ],
      "target": [
        0,
        1.5,
        0
      ],
      "near": 0.045599999999999995,
      "far": 683.9999999999999
    }
  }
}