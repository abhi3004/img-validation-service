import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";

import imageRoutes from "./routes/image.routes";

const app = express();

app.use(cors());
app.use(helmet());
app.use(morgan("dev"));
app.use(express.json());

app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
});

app.use("/api/images", imageRoutes);

export default app;