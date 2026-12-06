from io import BytesIO
from pathlib import Path
import requests
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image
from pydantic import BaseModel
from ultralytics import YOLO

app = FastAPI(title="YOLO Waste Object Detection API")

# Izinkan request dari server Next.js lokal
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

MODEL_PATH = Path(__file__).parent / "best.pt"
if not MODEL_PATH.exists():
    raise FileNotFoundError(f"File model tidak ditemukan di: {MODEL_PATH}")

# Muat model sekali saat server start agar hemat memori dan cepat
model = YOLO(str(MODEL_PATH))

# Sesuaikan nilai sisi kanan jika tabel kategori di website Anda pakai nama lain
LABEL_MAP = {
    "BIODEGRADABLE": "Organik",
    "CARDBOARD": "Kardus",
    "GLASS": "Kaca",
    "METAL": "Logam",
    "PAPER": "Kertas",
    "PLASTIC": "Plastik",
}

CONF_THRESHOLD = 0.35  # Naikkan ke 0.40 jika masih ada deteksi ganda


class ImageUrlRequest(BaseModel):
    imageUrl: str


def run_detection(image: Image.Image, conf: float = CONF_THRESHOLD):
    width, height = image.size
    results = model.predict(image, conf=conf, imgsz=640, verbose=False)
    boxes = results[0].boxes
    names = results[0].names

    detections = []
    for box in boxes:
        cls_id = int(box.cls[0])
        score = float(box.conf[0])
        raw_label = names[cls_id]
        x1, y1, x2, y2 = [round(v, 2) for v in box.xyxy[0].tolist()]

        detections.append(
            {
                "rawLabel": raw_label,
                "label": LABEL_MAP.get(raw_label.upper(), raw_label),
                "confidence": round(score * 100, 2),
                "bbox": [x1, y1, x2, y2],
            }
        )

    # Urutkan dari confidence tertinggi ke terendah
    detections.sort(key=lambda item: item["confidence"], reverse=True)

    return {
        "detected": len(detections) > 0,
        "count": len(detections),
        "primaryCategory": detections[0]["label"] if detections else "Tidak terdeteksi",
        "primaryRawLabel": detections[0]["rawLabel"] if detections else None,
        "primaryConfidence": detections[0]["confidence"] if detections else 0.0,
        "imageSize": {"width": width, "height": height},
        "detections": detections,
    }


@app.get("/health")
def health_check():
    return {"status": "ok", "classes": list(model.names.values())}


@app.post("/predict-url")
def predict_from_url(payload: ImageUrlRequest):
    try:
        resp = requests.get(payload.imageUrl, timeout=15)
        resp.raise_for_status()
        image = Image.open(BytesIO(resp.content)).convert("RGB")
        return run_detection(image)
    except requests.RequestException as exc:
        raise HTTPException(status_code=400, detail=f"Gagal mengunduh gambar dari URL: {exc}")
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Gagal menjalankan deteksi: {exc}")


@app.post("/predict-file")
async def predict_from_file(file: UploadFile = File(...)):
    try:
        content = await file.read()
        image = Image.open(BytesIO(content)).convert("RGB")
        return run_detection(image)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Gagal mendeteksi file: {exc}")