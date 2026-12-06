// src/app/api/classify-live/route.js
import { NextResponse } from "next/server";

const formDataToYolo = new FormData();
formDataToYolo.append("file", file);

const yoloRes = await fetch(`${process.env.YOLO_API_URL || "http://127.0.0.1:8000"}/predict-file`, {
  method: "POST",
  body: formDataToYolo,
});

const result = await yoloRes.json();

export async function POST(req) {
  try {
    const body = await req.json();
    const { base64Image, mimeType } = body;

    if (!base64Image) {
      return NextResponse.json(
        { message: "Gambar tidak ditemukan." },
        { status: 400 }
      );
    }

    const imageParts = {
      inlineData: {
        data: base64Image.split(",")[1] || base64Image, // Remove data:image/jpeg;base64, prefix if present
        mimeType: mimeType || "image/jpeg",
      },
    };

    const result = await model.generateContent({
      contents: [{ role: "user", parts: [{ text: prompt }, imageParts] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            classification: { type: "STRING" },
            count: { type: "NUMBER" },
            confidence: { type: "NUMBER" },
          },
          required: ["classification", "count", "confidence"],
        },
      },
    });

    return NextResponse.json(
      { 
        message: "Klasifikasi berhasil.",
        classification: geminiResponse.classification || "Tidak Diketahui",
        confidence: geminiResponse.confidence || 0.0,
        count: geminiResponse.count ?? 0
       },
      { status: 200 }
    );
  } catch (error) {
    console.error(`!!! FATAL ERROR in /api/classify-live:`, error);
    
    return NextResponse.json(
      { message: "Klasifikasi gagal.", error: error.message },
      { status: 500 }
    );
  }
}
