import { Router } from "express";
import { uploadImages } from "../middlewares/upload.middleware";
import { uploadImagesController } from "../controllers/image.controller";

const router = Router();

router.post("/upload", uploadImages, uploadImagesController);

export default router;