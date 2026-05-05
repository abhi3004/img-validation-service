import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { validateImage } from "./image-validation.service";
import type { DetectedFace } from "./face-detection.service";

const validFace: DetectedFace = {
    boundingBox: {
        width: 0.45,
        height: 0.45,
        left: 0.25,
        top: 0.18,
    },
};

test("rejects images with unsupported content formats", async () => {
    const validation = await validateImage(fileFromBuffer(Buffer.from("not an image")), {
        detectFaces: async () => [validFace],
    });

    assert.equal(validation.accepted, false);
    assert.equal(validation.reason, "Only JPEG, PNG, and HEIC images are allowed.");
});

test("rejects images below minimum file size", async () => {
    const image = await sharp({
        create: {
            width: 400,
            height: 400,
            channels: 3,
            background: "white",
        },
    })
        .jpeg()
        .toBuffer();

    const validation = await validateImage(fileFromBuffer(image), {
        detectFaces: async () => [validFace],
    });

    assert.equal(validation.accepted, false);
    assert.equal(validation.reason, "Image size must be at least 10 KB.");
});

test("rejects images below minimum resolution", async () => {
    const image = await noisyJpeg(200, 200);
    const validation = await validateImage(fileFromBuffer(image, { size: 20 * 1024 }), {
        detectFaces: async () => [validFace],
    });

    assert.equal(validation.accepted, false);
    assert.equal(validation.reason, "Image resolution must be at least 300x300.");
});

test("rejects blurry images", async () => {
    const image = await sharp({
        create: {
            width: 400,
            height: 400,
            channels: 3,
            background: "#777777",
        },
    })
        .jpeg()
        .toBuffer();

    const validation = await validateImage(fileFromBuffer(image, { size: 20 * 1024 }), {
        detectFaces: async () => [validFace],
    });

    assert.equal(validation.accepted, false);
    assert.equal(validation.reason, "Image is too blurry.");
});

test("rejects images too similar to an existing upload", async () => {
    const image = await noisyJpeg(400, 400);
    const firstValidation = await validateImage(fileFromBuffer(image), {
        detectFaces: async () => [validFace],
    });

    assert.equal(firstValidation.accepted, true);

    const secondValidation = await validateImage(fileFromBuffer(image), {
        existingHashes: [firstValidation.perceptualHash],
        detectFaces: async () => [validFace],
    });

    assert.equal(secondValidation.accepted, false);
    assert.equal(secondValidation.reason, "Image is too similar to an existing upload.");
});

test("rejects images without a clear face", async () => {
    const image = await noisyJpeg(400, 400);
    const validation = await validateImage(fileFromBuffer(image), {
        detectFaces: async () => [],
    });

    assert.equal(validation.accepted, false);
    assert.equal(validation.reason, "A clear face is required.");
});

test("rejects images when face validation cannot run", async () => {
    const image = await noisyJpeg(400, 400);
    const validation = await validateImage(fileFromBuffer(image), {
        detectFaces: async () => {
            throw new Error("face detector unavailable");
        },
    });

    assert.equal(validation.accepted, false);
    assert.equal(validation.reason, "Could not validate face in image.");
});

test("rejects images with multiple faces", async () => {
    const image = await noisyJpeg(400, 400);
    const validation = await validateImage(fileFromBuffer(image), {
        detectFaces: async () => [
            validFace,
            {
                boundingBox: {
                    width: 0.32,
                    height: 0.32,
                    left: 0.6,
                    top: 0.2,
                },
            },
        ],
    });

    assert.equal(validation.accepted, false);
    assert.equal(validation.reason, "Only one face is allowed.");
});

test("rejects images where the detected face is too small", async () => {
    const image = await noisyJpeg(400, 400);
    const validation = await validateImage(fileFromBuffer(image), {
        detectFaces: async () => [
            {
                boundingBox: {
                    width: 0.12,
                    height: 0.12,
                    left: 0.4,
                    top: 0.25,
                },
            },
        ],
    });

    assert.equal(validation.accepted, false);
    assert.equal(validation.reason, "Face is too small in the image.");
});

test("accepts a sharp supported image with one sufficiently large face", async () => {
    const image = await noisyJpeg(400, 400);
    const validation = await validateImage(fileFromBuffer(image), {
        detectFaces: async () => [validFace],
    });

    assert.equal(validation.accepted, true);
    assert.equal(validation.width, 400);
    assert.equal(validation.height, 400);
    assert.match(validation.perceptualHash, /^[0-9a-f]{16}$/);
});

async function noisyJpeg(width: number, height: number) {
    const pixels = Buffer.alloc(width * height * 3);

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const offset = (y * width + x) * 3;
            const value = (x * 31 + y * 17 + ((x ^ y) % 53) * 5) % 256;

            pixels[offset] = value;
            pixels[offset + 1] = (value + x) % 256;
            pixels[offset + 2] = (value + y) % 256;
        }
    }

    return sharp(pixels, {
        raw: {
            width,
            height,
            channels: 3,
        },
    })
        .jpeg({ quality: 95 })
        .toBuffer();
}

function fileFromBuffer(
    buffer: Buffer,
    overrides: Partial<Express.Multer.File> = {}
): Express.Multer.File {
    return {
        fieldname: "images",
        originalname: "face.jpg",
        encoding: "7bit",
        mimetype: "image/jpeg",
        size: buffer.length,
        buffer,
        ...overrides,
    } as Express.Multer.File;
}
