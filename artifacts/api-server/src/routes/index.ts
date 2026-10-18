import { Router, type IRouter } from "express";
import healthRouter from "./health";
import fnRouter from "./fn";
import storageRouter from "./storage";
import driverPasswordRouter from "./driver-password";

const router: IRouter = Router();

router.use(healthRouter);
router.use(driverPasswordRouter);
router.use(fnRouter);
router.use(storageRouter);

export default router;
