import sharp from "sharp";
import { detectFacesInImage, type DetectedFace } from "./face-detection.service";

type SupportedImageFormat = "jpeg" | "png" | "heic";

const ALLOWED_MIME_TYPES_BY_FORMAT: Record<SupportedImageFormat, Set<string>> = {
    jpeg: new Set(["image/jpeg", "image/jpg"]),
    png: new Set(["image/png"]),
    heic: new Set(["image/heic", "image/heif"]),
};

const MIN_FILE_SIZE = 10 * 1024;
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MIN_IMAGE_WIDTH = 300;
const MIN_IMAGE_HEIGHT = 300;
const BLUR_VARIANCE_THRESHOLD = 75;
const SIMILARITY_DISTANCE_THRESHOLD = 8;
const MIN_FACE_SIDE_RATIO = 0.2;
const MIN_FACE_AREA_RATIO = 0.08;
const PERCEPTUAL_HASH_PATTERN = /^[0-9a-f]{16}$/i;

type ValidateImageOptions = {
    existingHashes?: string[];
    detectFaces?: (imageBuffer: Buffer) => Promise<DetectedFace[]>;
};

type AcceptedImageValidation = {
    accepted: true;
    width: number;
    height: number;
    perceptualHash: string;
};

type RejectedImageValidation = {
    accepted: false;
    reason: string;
};

type ImageValidationResult = AcceptedImageValidation | RejectedImageValidation;

export async function validateImage(
    file: Express.Multer.File,
    options: ValidateImageOptions = {}
): Promise<ImageValidationResult> {
    const imageFormat = detectSupportedImageFormat(file.buffer);

    if (!imageFormat || !ALLOWED_MIME_TYPES_BY_FORMAT[imageFormat].has(file.mimetype)) {
        return {
            accepted: false,
            reason: "Only JPEG, PNG, and HEIC images are allowed.",
        };
    }

    if (file.size < MIN_FILE_SIZE) {
        return {
            accepted: false,
            reason: "Image size must be at least 10 KB.",
        };
    }

    if (file.size > MAX_FILE_SIZE) {
        return {
            accepted: false,
            reason: "Image size must be less than 5 MB.",
        };
    }

    try {
        const metadata = await sharp(file.buffer).metadata();

        if (!metadata.width || !metadata.height) {
            return {
                accepted: false,
                reason: "Could not read image dimensions.",
            };
        }

        if (metadata.width < MIN_IMAGE_WIDTH || metadata.height < MIN_IMAGE_HEIGHT) {
            return {
                accepted: false,
                reason: `Image resolution must be at least ${MIN_IMAGE_WIDTH}x${MIN_IMAGE_HEIGHT}.`,
            };
        }

        const blurScore = await calculateBlurScore(file.buffer);

        if (blurScore < BLUR_VARIANCE_THRESHOLD) {
            return {
                accepted: false,
                reason: "Image is too blurry.",
            };
        }

        const perceptualHash = await calculatePerceptualHash(file.buffer);

        if (hasSimilarImage(perceptualHash, options.existingHashes ?? [])) {
            return {
                accepted: false,
                reason: "Image is too similar to an existing upload.",
            };
        }

        const faceDetectionBuffer = await sharp(file.buffer)
            .rotate()
            .resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true })
            .jpeg({ quality: 85 })
            .toBuffer();

        const detectFaces = options.detectFaces ?? detectFacesInImage;
        const faces = await detectFaces(faceDetectionBuffer).catch(() => null);

        if (!faces) {
            return {
                accepted: false,
                reason: "Could not validate face in image.",
            };
        }

        if (faces.length === 0) {
            return {
                accepted: false,
                reason: "A clear face is required.",
            };
        }

        if (faces.length > 1) {
            return {
                accepted: false,
                reason: "Only one face is allowed.",
            };
        }

        if (isFaceTooSmall(faces[0])) {
            return {
                accepted: false,
                reason: "Face is too small in the image.",
            };
        }

        return {
            accepted: true,
            width: metadata.width,
            height: metadata.height,
            perceptualHash,
        };
    } catch {
        return {
            accepted: false,
            reason: "Invalid or unreadable image file.",
        };
    }
}

function detectSupportedImageFormat(buffer: Buffer): SupportedImageFormat | null {
    if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
        return "jpeg";
    }

    if (
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
    ) {
        return "png";
    }

    if (isHeic(buffer)) {
        return "heic";
    }

    return null;
}

function isHeic(buffer: Buffer) {
    if (buffer.length < 12 || buffer.toString("ascii", 4, 8) !== "ftyp") {
        return false;
    }

    const heicBrands = new Set(["heic", "heix", "hevc", "hevx"]);
    const scanLimit = Math.min(buffer.length - 3, 64);

    for (let offset = 8; offset < scanLimit; offset += 4) {
        if (heicBrands.has(buffer.toString("ascii", offset, offset + 4))) {
            return true;
        }
    }

    return false;
}

async function calculateBlurScore(buffer: Buffer) {
    const { data, info } = await sharp(buffer)
        .rotate()
        .resize({ width: 512, height: 512, fit: "inside", withoutEnlargement: true })
        .grayscale()
        .raw()
        .toBuffer({ resolveWithObject: true });

    const pixel = (x: number, y: number) => data[(y * info.width + x) * info.channels];
    let count = 0;
    let sum = 0;
    let sumSquares = 0;

    for (let y = 1; y < info.height - 1; y += 1) {
        for (let x = 1; x < info.width - 1; x += 1) {
            const value =
                4 * pixel(x, y) -
                pixel(x - 1, y) -
                pixel(x + 1, y) -
                pixel(x, y - 1) -
                pixel(x, y + 1);

            count += 1;
            sum += value;
            sumSquares += value * value;
        }
    }

    if (count === 0) {
        return 0;
    }

    const mean = sum / count;
    return sumSquares / count - mean * mean;
}

async function calculatePerceptualHash(buffer: Buffer) {
    const { data, info } = await sharp(buffer)
        .rotate()
        .resize(9, 8, { fit: "fill" })
        .grayscale()
        .raw()
        .toBuffer({ resolveWithObject: true });

    let hash = 0n;
    let bit = 0;

    for (let y = 0; y < info.height; y += 1) {
        for (let x = 0; x < info.width - 1; x += 1) {
            const left = data[(y * info.width + x) * info.channels];
            const right = data[(y * info.width + x + 1) * info.channels];

            if (left > right) {
                hash |= 1n << BigInt(63 - bit);
            }

            bit += 1;
        }
    }

    return hash.toString(16).padStart(16, "0");
}

function hasSimilarImage(hash: string, existingHashes: string[]) {
    return existingHashes.some((existingHash) => {
        if (!PERCEPTUAL_HASH_PATTERN.test(hash) || !PERCEPTUAL_HASH_PATTERN.test(existingHash)) {
            return false;
        }

        return hammingDistance(hash, existingHash) <= SIMILARITY_DISTANCE_THRESHOLD;
    });
}

function hammingDistance(hashA: string, hashB: string) {
    let difference = BigInt(`0x${hashA}`) ^ BigInt(`0x${hashB}`);
    let distance = 0;

    while (difference > 0n) {
        distance += Number(difference & 1n);
        difference >>= 1n;
    }

    return distance;
}

function isFaceTooSmall(face: DetectedFace) {
    const { width, height } = face.boundingBox;

    return (
        width < MIN_FACE_SIDE_RATIO ||
        height < MIN_FACE_SIDE_RATIO ||
        width * height < MIN_FACE_AREA_RATIO
    );
}
