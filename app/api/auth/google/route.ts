import { createRemoteJWKSet, jwtVerify } from "jose";
import { googleClientId } from "../../../../lib/googleClientId";
import { tokenFrom } from "../../../../lib/sessionToken";
import { API_BASE, decodeResponse } from "../../../../lib/transport";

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

  const language = ["en","es","pt","ar","cn"].includes(body.language) ? body.language : "en";
  const channelId = typeof body.channelId === "string" ? body.channelId.slice(0,128) : "";
  try {
    const url = new URL("user/register", API_BASE);
    url.searchParams.set("language", language);
    if (channelId) url.searchParams.set("channelId", channelId);
    const response = await fetch(url, {
      method:"POST", redirect:"error", cache:"no-store", signal:AbortSignal.timeout(15000),
      headers:{"Content-Type":"application/json","X-Package-Name":"com.cinera","R-18":"0",device:"web",language,channelId},
      body:JSON.stringify({type:"google", accountId:claims.sub, email:claims.email,
        nickname:claims.name || "Google User", profile:claims.picture,
        ...(typeof body.prepareId === "string" && body.prepareId ? {prepareId:body.prepareId} : {})}),
    });
    const result = await decodeResponse(await response.text());
    if (!response.ok || ![0,200].includes(Number(result?.code ?? response.status)))
      return reply({message:"Cinera could not sign in this account. Please try again."}, 502);
    const token = tokenFrom(await decodeResponse(result?.data ?? result));
    if (token) return reply({token}, 200);
  } catch { /* The upstream API can be temporarily unavailable. */ }
  return reply({message:"Cinera sign-in was not confirmed. Please try again."}, 502);
}
