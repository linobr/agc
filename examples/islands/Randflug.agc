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
      "id": "ac1c0656-a227-420c-baa3-e60eabbcc9d4",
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
      "id": "d3457eb0-fb3f-41f5-9982-8c2e0605513c",
      "name": "Ruby",
      "type": "collectible",
      "position": [
        7,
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
      "id": "e4956648-3080-4587-a63b-414df345a9f2",
      "name": "Kristall B",
      "type": "collectible",
      "position": [
        -2.4632644128356675,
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
      "id": "c16980b1-d788-4ba8-9a72-239847b88033",
      "name": "Kristall C",
      "type": "collectible",
      "position": [
        0,
        0.76,
        -2.4632644128356675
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
      "id": "3cd233ad-e084-440c-9d43-ba7dec894f01",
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
      "id": "d4cabacc-0635-45ad-8c89-7a76e623d445",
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
        "fileName": "agc-v6-shrink-20-4-pick-2-of-3-must-A_d3457eb0-fb3f-41f5-9982-8c2e0605513c_e4956648-3080-4587-a63b-414df345a9f2_c16980b1-d788-4ba8-9a72-239847b88033.glb",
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