"""Original digital SVG studies. They are modern interpretations, not historical reproductions."""

ASSETS = [
    {"id": "butterfly_study", "culture_item_id": "m01", "name": "蝶翼·现代演绎", "category": "动物与神话", "path": "/assets/motifs/butterfly.svg"},
    {"id": "fish_study", "culture_item_id": "m03", "name": "游鱼·现代演绎", "category": "动物与神话", "path": "/assets/motifs/fish.svg"},
    {"id": "flower_study", "culture_item_id": "m05", "name": "花叶·现代演绎", "category": "植物", "path": "/assets/motifs/flower.svg"},
    {"id": "chain_study", "culture_item_id": "m13", "name": "连环·现代演绎", "category": "几何与自然", "path": "/assets/motifs/chain.svg"},
    {"id": "sun_study", "culture_item_id": "m19", "name": "日光·现代演绎", "category": "几何与自然", "path": "/assets/motifs/sun.svg"},
    {"id": "frog_study", "culture_item_id": "m20", "name": "青蛙·现代演绎", "category": "动物与神话", "path": "/assets/motifs/frog.svg"},
]

for asset in ASSETS:
    asset.update(asset_type="svg", recolorable=True, source="AI织梦原创数字图形；取对应知识条目的题材作为设计灵感", license_status="original_modern_interpretation")

# These are crops of documented photographs, used as image patches rather than
# claims that the original garment was made into any of the mockup products.
ASSETS.extend([
    {
        "id": "museum_square_photo", "culture_item_id": None, "name": "苗绣展品 · 彩绣方片", "category": "馆藏影像",
        "path": "/assets/reference/miao-embroidery-museum.jpg", "asset_type": "jpg", "recolorable": False,
        "source": "Daderot 摄，云南省博物馆苗绣展品；Wikimedia Commons；公有领域。取照片左下方局部。",
        "source_url": "https://commons.wikimedia.org/wiki/File:Miao_embroidery_-_Yunnan_Provincial_Museum-_DSC02190.JPG",
        "license_status": "public_domain", "crop": {"x": 80, "y": 365, "w": 300, "h": 325, "image_width": 960, "image_height": 720},
    },
    {
        "id": "miao_skirt_photo", "culture_item_id": None, "name": "贵州苗族节日裙 · 绣饰", "category": "馆藏影像",
        "path": "/assets/reference/miao-skirt.jpg", "asset_type": "jpg", "recolorable": False,
        "source": "Hiart 摄，檀香山艺术博物馆藏贵州苗族节日裙（11138.1）；Wikimedia Commons；CC0 1.0。取裙摆局部。",
        "source_url": "https://commons.wikimedia.org/wiki/File:Child%27s_festival_skirt,_Miao_people,_Honolulu_Museum_of_Art_11138.1.JPG",
        "license_status": "CC0-1.0", "crop": {"x": 600, "y": 2350, "w": 1800, "h": 560, "image_width": 3005, "image_height": 3205},
    },
    {
        "id": "miao_waistcoat_photo", "culture_item_id": None, "name": "苗族节日马甲 · 绣带", "category": "馆藏影像",
        "path": "/assets/reference/miao-waistcoat.jpg", "asset_type": "jpg", "recolorable": False,
        "source": "Hiart 摄，檀香山艺术博物馆藏苗族节日马甲（11200.1）；Wikimedia Commons；CC0 1.0。取下缘绣带局部。",
        "source_url": "https://commons.wikimedia.org/wiki/File:Child%27s_festival_waistcoat_from_China,_Miao_people,_c._1940,_Honolulu_Museum_of_Art.jpg",
        "license_status": "CC0-1.0", "crop": {"x": 150, "y": 1030, "w": 1010, "h": 360, "image_width": 1302, "image_height": 1512},
    },
])

ASSET_IDS = {asset["id"] for asset in ASSETS}
