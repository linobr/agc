{
  "format": "agc-project",
  "version": 15,
  "presentation": {
    "lighting": "studio",
    "exposure": 1.05,
    "background": "light",
    "coastStyle": "tidal"
  },
  "gameplay": [
    {
      "id": "79dee82f-cc73-4e37-952d-4b3ca3a6d9a7",
      "name": "Sichere Landung",
      "type": "goal",
      "position": [
        0,
        0.8,
        0
      ],
      "size": [
        12,
        1.6,
        12
      ],
      "enabled": true,
      "rules": [],
      "requireAll": true
    },
    {
      "id": "fb38bd64-d2ca-4d28-b883-e049b9ecc0ca",
      "name": "Kristall A",
      "type": "collectible",
      "position": [
        2.4632644128356675,
        0.76,
        0
      ],
      "size": [
        0.54,
        0.54,
        0.54
      ],
      "enabled": true,
      "rules": []
    },
    {
      "id": "88fa1c35-bb18-4687-9cc6-b08e950b3d65",
      "name": "Kristall B",
      "type": "collectible",
      "position": [
        -16,
        0.76,
        0
      ],
      "size": [
        0.54,
        0.54,
        0.54
      ],
      "enabled": true,
      "rules": []
    },
    {
      "id": "bd33ea25-5153-4b81-90b5-8779dbd5d44f",
      "name": "Kristall C",
      "type": "collectible",
      "position": [
        0,
        0.76,
        -7.2
      ],
      "size": [
        0.54,
        0.54,
        0.54
      ],
      "enabled": true,
      "rules": []
    },
    {
      "id": "df464200-6542-4938-ba05-9ba8ffc4dbbe",
      "name": "Bonus · Stern",
      "type": "collectible",
      "position": [
        0,
        0.76,
        2.4632644128356675
      ],
      "size": [
        0.54,
        0.54,
        0.54
      ],
      "enabled": true,
      "rules": [],
      "shape": "star",
      "optional": true
    }
  ],
  "walk": {
    "slope": 40,
    "stepHeight": 0.2,
    "minArea": 0.1,
    "spawnMode": "manual",
    "spawn": [
      0,
      0.04,
      0
    ]
  },
  "objects": [
    {
      "id": "2093a96d-81b9-4ceb-b4b5-58ed2446cc42",
      "name": "Tidebreak",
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
        "fileName": "agc-v6-shrink-20-4-pick-2-of-3-must-A_fb38bd64-d2ca-4d28-b883-e049b9ecc0ca_88fa1c35-bb18-4687-9cc6-b08e950b3d65_bd33ea25-5153-4b81-90b5-8779dbd5d44f.glb",
        "byteLength": 31796,
        "sha256": "a5e9f49e940d51c28407d2bde002b60e292b451cf38440ee8cf80caa39d4bef3"
      }
    }
  ],
  "editor": {
    "selectedId": null,
    "tool": "select",
    "collidersVisible": false,
    "camera": {
      "position": [
        0,
        17,
        7.999999999999997
      ],
      "target": [
        0,
        0,
        0
      ],
      "near": 0.02,
      "far": 260
    }
  }
}