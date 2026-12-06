// src/app/api/classify/route.js
import { db } from "@/db/db";
import { submissionsImages, classifications } from "@/db/schema";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";

const YOLO_API_URL = process.env.YOLO_API_URL || "http://127.0.0.1:8000";

// Pemetaan kelas mentah YOLO agar cocok dengan kategori bawaan website & dashboard admin
const YOLO_TO_APP_CATEGORY = {
  BIODEGRADABLE: "Organik",
  PLASTIC: "Plastik Daur Ulang",
  PAPER: "Kertas Daur Ulang",
  CARDBOARD: "Kardus",
  GLASS: "Kaca Daur Ulang",
  METAL: "Logam Daur Ulang",
};

export async function POST(req) {
  let imageId;
  let submissionId;

  try {
    const body = await req.json();
    imageId = body.imageId;
    submissionId = body.submissionId;
    const { imageUrl } = body;

    if (!imageId || !imageUrl || !submissionId) {
      return NextResponse.json(
        { message: "Data tidak lengkap." },
        { status: 400 }
      );
    }

    await db
      .update(submissionsImages)
      .set({ status: "Processing" })
      .where(eq(submissionsImages.id, imageId));

    revalidatePath("/submissions");
    revalidatePath(`/submissions/${submissionId}`);

    // Kirim URL gambar Supabase ke server FastAPI YOLO
    const yoloRes = await fetch(`${YOLO_API_URL}/predict-url`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageUrl }),
    });

    if (!yoloRes.ok) {
      const errorText = await yoloRes.text();
      console.error(`YOLO API error (${yoloRes.status}): ${errorText}`);
      throw new Error(
        `Server YOLO gagal memproses gambar (Status ${yoloRes.status}).`
      );
    }

    const yoloData = await yoloRes.json();

    // Tentukan hasil kategori, jumlah objek, dan confidence (skala 0 - 1)
    let classificationResult = "Tidak Ada Sampah";
    let wasteCount = 0;
    let confidence = 0.0;

    if (yoloData.detected && yoloData.count > 0) {
      const rawKey = (yoloData.primaryRawLabel || "").toUpperCase();
      classificationResult =
        YOLO_TO_APP_CATEGORY[rawKey] ||
        yoloData.primaryCategory ||
        "Sampah Lainnya";

      wasteCount = Number(yoloData.count) || 0;

      const rawConf = Number(yoloData.primaryConfidence) || 0;
      confidence =
        rawConf > 1 ? Number((rawConf / 100).toFixed(4)) : rawConf;
    }

    await db.insert(classifications).values({
      imageId,
      classificationResult,
      confidence,
      wasteCount,
    });

    await db
      .update(submissionsImages)
      .set({ status: "Completed" })
      .where(eq(submissionsImages.id, imageId));

    revalidatePath("/submissions");
    revalidatePath(`/submissions/${submissionId}`);

    return NextResponse.json(
      {
        message: "Klasifikasi YOLO berhasil.",
        result: {
          classification: classificationResult,
          count: wasteCount,
          confidence,
          detections: yoloData.detections || [],
        },
      },
      { status: 200 }
    );
  } catch (error) {
    console.error(
      `!!! FATAL ERROR in /api/classify (YOLO) for imageId ${imageId}:`,
      error
    );

    if (imageId) {
      try {
        await db
          .update(submissionsImages)
          .set({ status: "Failed" })
          .where(eq(submissionsImages.id, imageId));
        revalidatePath("/submissions");
        if (submissionId) {
          revalidatePath(`/submissions/${submissionId}`);
        }
      } catch (updateError) {
        console.error(
          `Failed to update status to Failed for imageId ${imageId}:`,
          updateError
        );
      }
    }

    return NextResponse.json(
      { message: "Klasifikasi gagal.", error: error.message },
      { status: 500 }
    );
  }
}