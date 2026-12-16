// Pin each model to a revision and each file to its size and SHA-256.
export const models = {
  "dino": {
    "repo": "onnx-community/grounding-dino-tiny-ONNX",
    "revision": "ff690b0a8050566c290287545bd059350f3e9096",
    "files": {
      "config.json": [1579, "f4b79138d4a83efb56ebad85c194a5a99a57102204c9829f76c0cd109acb0aeb"],
      "onnx/model_quantized.onnx": [203824675, "70bf2d3310d1ae73769c96a71e00cbf2861eb33a1f4d97d84a108a7bf02c03c9"],
      "preprocessor_config.json": [496, "ffc8a8a93bb1782cc6f84a37b83babb0660bb19146e52600c122335a798b503f"],
      "special_tokens_map.json": [695, "5d5b662e421ea9fac075174bb0688ee0d9431699900b90662acd44b2a350503a"],
      "tokenizer.json": [711396, "d241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66"],
      "tokenizer_config.json": [1267, "5723ed14feabd5c974010123a7c93005116bdc5e3d69bcce3d9334987241f53c"]
    }
  },
  "clip": {
    "repo": "Xenova/clip-vit-base-patch32",
    "revision": "6b7c523703ae26e39be4b03774966f8571c7f523",
    "files": {
      "config.json": [4524, "493ef57ff783e42d1530c91b53469b7fdf8db8a9c1408e86998fcb7899a4f495"],
      "onnx/model_quantized.onnx": [153695702, "0898a3facfdb27f0a041e57649b4989cfd094e4a0040d6ae75ed69917dfc7328"],
      "preprocessor_config.json": [520, "6f638fb9401a6d6296feff533ee7efe657b787c49f954f82f5906b36ef2a1b1f"],
      "special_tokens_map.json": [472, "c4864a9376a8401918425bed71fc14fc0e81f9b59ec45c1cf96cccb2df508eac"],
      "tokenizer.json": [2224119, "f7f3b7af117d467b58374797691a6438d3e6b9e9cef800dfd5dced7f697a90cd"],
      "tokenizer_config.json": [775, "60ba2912bc6344c94bc16bbdec27fa1209409167b6f2fdf3cfe9e65462ea3967"]
    }
  },
  "florence": {
    "repo": "onnx-community/Florence-2-base-ft",
    "revision": "e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f",
    "files": {
      "added_tokens.json": [22410, "ba67457c577895525996e7a42d7da60a05856506ea4fd25ff9a023a64662f74b"],
      "config.json": [5432, "d90c22ed72eb55291f183fcd9b98ebd3bd3d92bfcffb6c7f6e1606085e793525"],
      "generation_config.json": [292, "7b8eb17bbd6cf8a07f619ad83ae03881eff05b6b9237bab89005b40e77783c29"],
      "onnx/decoder_model_merged_quantized.onnx": [98177697, "f22f52f980c33df0efa15932c2f3db6d9d3595ce6387eca938b8cfe23dc4c641"],
      "onnx/embed_tokens_quantized.onnx": [39390433, "6b2258db1c8ee9b160576ccde3cd3814d83a2edaed0dd1c6ca9ff3c38fa62214"],
      "onnx/encoder_model_quantized.onnx": [43651493, "f4ad7a68f1fb875d3bcf735ea14a7021b7ba7e83baf7cf10289881b4ed6d9b85"],
      "onnx/vision_encoder_quantized.onnx": [93746540, "3b79d54f23f666f731549db23cb070c35a979ce19cbd9720e90e67a78dc9768c"],
      "preprocessor_config.json": [2673, "c892857e34a7082284983a7717717d39c9bf7e574f1f41d80d4c918c97502efa"],
      "special_tokens_map.json": [146627, "72ff172dc769bc1551b1b4211628ce3271643bc60379e4da45d85a9be9332c39"],
      "tokenizer.json": [2297961, "d69dcdb2323e124ac4f800cb9863ddccea0d7bb11e16125e8df3bd60f2f8aeac"],
      "tokenizer_config.json": [197658, "d8e64607233cb53b619fb46664f6cad08176c26e0e8735b2d30d888364f19600"]
    }
  }
};
