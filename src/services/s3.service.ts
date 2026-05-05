import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { randomUUID } from "crypto";
import { env } from "../utils/env";

const s3Client = new S3Client({
    region: env.AWS_REGION,
    credentials: {
        accessKeyId: env.AWS_ACCESS_KEY_ID,
        secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
    },
});

export async function uploadImageToS3(file: Express.Multer.File) {
    const extension = file.originalname.split(".").pop();
    const key = `uploads/${randomUUID()}.${extension}`;

    await s3Client.send(
        new PutObjectCommand({
            Bucket: env.AWS_S3_BUCKET,
            Key: key,
            Body: file.buffer,
            ContentType: file.mimetype,
        })
    );

    const s3Url = `https://${env.AWS_S3_BUCKET}.s3.${env.AWS_REGION}.amazonaws.com/${key}`;

    return {
        key,
        url: s3Url,
    };
}