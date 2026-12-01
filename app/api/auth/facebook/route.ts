import { createHmac } from "node:crypto";
import { facebookAppId, facebookVersion } from "../../../../lib/facebookConfig";
import { registerSocialAccount } from "../../../../lib/registerSocialAccount";

const graph = "https://graph.facebook.com/" + facebookVersion + "/";
const fail = (message: string, status: number) => Response.json({message}, {status, headers: {"Cache-Control":"no-store"}});

function graphRequest(url: URL, token: string) {
  return fetch(url, {headers:{Authorization:"Bearer " + token}, cache:"no-store", redirect:"error", signal:AbortSignal.timeout(10000)});
}

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site" ||
      request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return fail("Invalid sign-in request.", 400);
  const body = await request.json().catch(()=>null);
  const token = body?.credential;
  if (typeof token !== "string" || !token || token.length > 16384)
    return fail("Missing or invalid Facebook credential.", 400);
  const secret = process.env.FACEBOOK_APP_SECRET;
  if (!secret) return fail("Facebook sign-in is not configured.", 503);
  try {
    const debugUrl = new URL("debug_token", graph);
    debugUrl.searchParams.set("input_token", token);
    const check = await graphRequest(debugUrl, facebookAppId + "|" + secret);
    if (!check.ok) return fail("Facebook could not verify this login. Please try again.", 502);
    const {data} = await check.json();
    const now = Date.now() / 1000;
    if (data?.is_valid !== true || data.type !== "USER" || data.app_id !== facebookAppId ||
        typeof data.user_id !== "string" || !data.user_id ||
        (data.expires_at > 0 && data.expires_at <= now) ||
        (data.data_access_expires_at > 0 && data.data_access_expires_at <= now))
      return fail("Facebook sign-in could not be verified.", 401);

    const url = new URL("me", graph);
    url.searchParams.set("fields","id,name,email,picture");
    url.searchParams.set("appsecret_proof",createHmac("sha256",secret).update(token).digest("hex"));
    const result = await graphRequest(url, token);
    if (!result.ok) return fail("Facebook profile unavailable. Please try again.", 502);
    const profile = await result.json();
    if (profile.id !== data.user_id) return fail("Facebook account mismatch.", 401);
    return registerSocialAccount({type:"facebook", accountId:profile.id, email:profile.email,
      nickname:profile.name || "Facebook User", profile:profile.picture?.data?.url}, body);
  } catch {
    return fail("Facebook sign-in is temporarily unavailable.", 502);
  }
}
