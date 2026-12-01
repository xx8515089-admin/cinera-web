import { tokenFrom } from "./sessionToken";
import { API_BASE, decodeResponse } from "./transport";

type Identity = { type: "google" | "facebook"; accountId: string; email?: string; nickname: string; profile?: string };
type Context = { language?: string; channelId?: string; prepareId?: string };
const reply = (body: object, status: number) => Response.json(body, {status, headers: {"Cache-Control":"no-store"}});

export async function registerSocialAccount(identity: Identity, context: Context) {
  const language = ["en","es","pt","ar","cn"].includes(context.language ?? "") ? context.language! : "en";
  const channelId = typeof context.channelId === "string" ? context.channelId.slice(0,128) : "";
  try {
    const url = new URL("user/register", API_BASE);
    url.searchParams.set("language", language);
    if (channelId) url.searchParams.set("channelId", channelId);
    const response = await fetch(url, {
      method:"POST", redirect:"error", cache:"no-store", signal:AbortSignal.timeout(15000),
      headers:{"Content-Type":"application/json","X-Package-Name":"com.cinera","R-18":"0",device:"web",language,channelId},
      body:JSON.stringify({...identity,
        ...(typeof context.prepareId === "string" && context.prepareId ? {prepareId:context.prepareId} : {})}),
    });
    const result = await decodeResponse(await response.text());
    if (!response.ok || ![0,200].includes(Number(result?.code ?? response.status)))
      return reply({message:"Cinera could not sign in this account. Please try again."}, 502);
    const token = tokenFrom(await decodeResponse(result?.data ?? result));
    if (token) return reply({token}, 200);
  } catch { /* The upstream API can be temporarily unavailable. */ }
  return reply({message:"Cinera sign-in was not confirmed. Please try again."}, 502);
}
