import app from "./app";
import { env } from "./utils/env";
app.listen(Number(env.PORT), () => {
    console.log(`Server running on port ${env.PORT}`);
});
