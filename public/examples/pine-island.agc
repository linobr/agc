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
      "id": "beacon",
      "type": "collectible",
      "name": "Sun crystal",
      "enabled": true,
      "position": [
        0,
        2.94,
        -2.7
      ],
      "size": [
        0.8,
        1.1,
        0.8
      ],
      "rules": []
    },
    {
      "id": "home",
      "type": "goal",
      "name": "Bridge entrance",
      "enabled": true,
      "position": [
        0,
        3.02,
        2.7
      ],
      "size": [
        2,
        2,
        1.7
      ],
      "requireAll": true,
      "rules": []
    }
  ],
  "walk": {
    "slope": 40,
    "stepHeight": 0.2,
    "minArea": 0.1,
    "spawnMode": "manual",
    "spawn": [
      0,
      2.05,
      2.7
    ]
  },
  "objects": [
    {
      "id": "island",
      "name": "Pine Island",
      "kind": "model",
      "bodyType": "static",
      "collider": "box",
      "transform": {
        "position": [
          0,
          0,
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
          0,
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
        "crop": null,
        "crops": [],
        "offset": [
          0,
          0,
          0
        ],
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
        "fileName": "pine-island.glb",
        "byteLength": 362940,
        "sha256": "b3c03e359345705ed5168ffd74bf993c5ec693bebf70d06cb6af5c30261f2e2d"
      }
    }
  ],
  "editor": {
    "selectedId": null,
    "tool": "select",
    "collidersVisible": false,
    "camera": {
      "position": [
        11,
        14,
        17
      ],
      "target": [
        0,
        3.15,
        0
      ],
      "near": 0.025,
      "far": 500
    }
  }
}
