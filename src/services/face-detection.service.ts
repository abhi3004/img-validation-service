import { DetectFacesCommand, RekognitionClient } from "@aws-sdk/client-rekognition";
import { env } from "../utils/env";

export type DetectedFace = {
    boundingBox: {
        width: number;
        height: number;
        left: number;
        top: number;
    };
};

const rekognitionClient = new RekognitionClient({
    region: env.AWS_REGION,
    credentials: {
        accessKeyId: env.AWS_ACCESS_KEY_ID,
        secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
    },
});

export async function detectFacesInImage(imageBuffer: Buffer): Promise<DetectedFace[]> {
    const response = await rekognitionClient.send(
        new DetectFacesCommand({
            Image: {
                Bytes: imageBuffer,
            },
            Attributes: ["DEFAULT"],
        })
    );

    return (response.FaceDetails ?? [])
        .filter((face) => face.BoundingBox)
        .map((face) => ({
            boundingBox: {
                width: face.BoundingBox?.Width ?? 0,
                height: face.BoundingBox?.Height ?? 0,
                left: face.BoundingBox?.Left ?? 0,
                top: face.BoundingBox?.Top ?? 0,
            },
        }));
}
