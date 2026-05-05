import { Request, Response } from "express";
import { prisma } from "../utils/prisma";
import { validateImage } from "../services/image-validation.service";
import { uploadImageToS3 } from "../services/s3.service";

export async function uploadImagesController(req: Request, res: Response) {
    try {
        const files = req.files as Express.Multer.File[];

        if (!files || files.length === 0) {
            return res.status(400).json({
                message: "No images uploaded.",
            });
        }

        const accepted = [];
        const rejected = [];
        const existingHashes = (
            await prisma.imageUpload.findMany({
                where: {
                    status: "ACCEPTED",
                    perceptualHash: {
                        not: null,
                    },
                },
                select: {
                    perceptualHash: true,
                },
            })
        )
            .map((image) => image.perceptualHash)
            .filter((hash): hash is string => Boolean(hash));

        for (const file of files) {
            const validation = await validateImage(file, { existingHashes });

            if (!validation.accepted) {
                const savedRejectedImage = await prisma.imageUpload.create({
                    data: {
                        originalName: file.originalname,
                        mimeType: file.mimetype,
                        size: file.size,
                        status: "REJECTED",
                        rejectionReason: validation.reason,
                    },
                });

                rejected.push(savedRejectedImage);
                continue;
            }

            const s3Result = await uploadImageToS3(file);

            const savedAcceptedImage = await prisma.imageUpload.create({
                data: {
                    originalName: file.originalname,
                    mimeType: file.mimetype,
                    size: file.size,
                    status: "ACCEPTED",
                    s3Key: s3Result.key,
                    s3Url: s3Result.url,
                    width: validation.width,
                    height: validation.height,
                    perceptualHash: validation.perceptualHash,
                },
            });

            existingHashes.push(validation.perceptualHash);
            accepted.push(savedAcceptedImage);
        }

        return res.status(201).json({
            message: "Images processed.",
            accepted,
            rejected,
        });
    } catch (error) {
        console.error("Upload error:", error);

        return res.status(500).json({
            message: "Something went wrong while uploading images.",
        });
    }
}
