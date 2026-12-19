import {SessionActor as BaseSessionActor} from "./AmmunitionSessionActor";
import {readCampaignState} from "./campaignRead";

export class SessionActor extends BaseSessionActor {
  override async fetch(request: Request): Promise<Response> {
    if (request.method === "GET" && new URL(request.url).pathname === "/read") return readCampaignState(request, this.ctx.storage);
    return super.fetch(request);
  }
}
