// @ts-nocheck
import { getAuth } from "@clerk/express";
import type { NextFunction, Request, Response } from "express";

type ClerkUser = {
  primary_email_address_id?: string | null;
  email_addresses?: Array<{ id: string; email_address: string }>;
};

export async function requireAssessmentAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const userId = getAuth(req).userId;
  if (!userId) {
    res.status(401).json({ error: "Inicia sesión para continuar." });
    return;
  }

  const allowedEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!allowedEmail || !secretKey) {
    req.log.error("Admin access is not configured.");
    res.status(503).json({ error: "El acceso de administración no está configurado." });
    return;
  }

  const response = await fetch(
    `https://api.clerk.com/v1/users/${encodeURIComponent(userId)}`,
    { headers: { Authorization: `Bearer ${secretKey}` } },
  );
  if (!response.ok) {
    req.log.warn({ statusCode: response.status }, "Unable to verify admin identity");
    res.status(503).json({ error: "No fue posible verificar la cuenta." });
    return;
  }

  const user = (await response.json()) as ClerkUser;
  const email = user.email_addresses?.find(
    (address) => address.id === user.primary_email_address_id,
  )?.email_address;

  if (!email || email.trim().toLowerCase() !== allowedEmail) {
    res.status(403).json({ error: "Esta cuenta no tiene acceso de administración." });
    return;
  }

  next();
}

