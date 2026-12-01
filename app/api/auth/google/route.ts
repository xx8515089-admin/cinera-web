import { createRemoteJWKSet, jwtVerify } from "jose";
import { googleClientId } from "../../../../lib/googleClientId";
import { registerSocialAccount } from "../../../../lib/registerSocialAccount";

const keys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
const reply = (body: object, status: number) => Response.json(body, {status, headers: {"Cache-Control":"no-store"}});

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site" ||
      request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return reply({message:"Invalid sign-in request."}, 400);
  const body = await request.json().catch(() => null);
  if (typeof body?.credential !== "string" || !body.credential || body.credential.length > 16384)
    return reply({message:"Missing or invalid Google credential."}, 400);
  let claims;
  try {
    const verified = await jwtVerify(body.credential, keys, {
      audience: googleClientId, issuer: ["https://accounts.google.com", "accounts.google.com"],
      algorithms: ["RS256"], requiredClaims: ["sub", "exp", "email"],
    });
    claims = verified.payload;
  } catch {
    return reply({message:"Google sign-in could not be verified. Please try again."}, 401);
  }
  if (!claims.sub || typeof claims.email !== "string" || claims.email_verified !== true)
    return reply({message:"A verified Google email is required."}, 401);

  return registerSocialAccount({type:"google", accountId:claims.sub, email:claims.email,
    nickname: typeof claims.name === "string" ? claims.name : "Google User",
    profile: typeof claims.picture === "string" ? claims.picture : undefined}, body);
}
