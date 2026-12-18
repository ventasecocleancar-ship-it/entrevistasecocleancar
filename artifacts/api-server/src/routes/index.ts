import { Router, type IRouter } from "express";
import healthRouter from "./health";
import preinterviewRouter from "./preinterview";

const router: IRouter = Router();

router.use(healthRouter);
router.use(preinterviewRouter);

export default router;
