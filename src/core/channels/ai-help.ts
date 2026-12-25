// AI help for connecting channels (DEC-009, REQ-008). Pure functions, each in a module of its own; the channels API wires them in.
//
//  - suggestChannels: from the owner's approved passport, ideas for where the audience talks. Input is trusted.
//    The answer is untrusted text from a model, so it is validated and filtered; every address is only an idea
//    that the application verifies later when the channel is assessed.
//  - suggestGoal: from the same passport, one promotion goal the owner may use (a goal idea, never saved here).
//  - suggestRoles: from the same passport, honest voices (roles) and login-name ideas for one platform (DEC-010).
//  - planChannel: what to do on one connected channel (DEC-013): steps, formats, what the owner prepares, what to watch out for.
//  - draftSiteProfile: for an unknown website the AI prepares a declarative profile for the universal connector.
//    The website outline is UNTRUSTED (prompt injection), so this only runs on an engine that has no tools, the
//    outline sits in a delimited data block, and the result is JSON that the connector's validator must accept.
//    It is never code and never executed.
//
// Neither function stores or sends anything. Engine failures never crash the caller: suggestChannels reports them as
// AiError, draftSiteProfile turns them into manual instructions. A cancel is always rethrown.
//
// The shared helpers (fence, oneLine, plainText, unsafe, askWithRepair, productBlock) live in ../assist/kit, what several of these functions share
// in ./ai-help-rules.

export { suggestChannels, type SuggestInput } from './ai-channel-ideas'
export { suggestGoal, type GoalSuggestInput } from './ai-goal-idea'
export { suggestRoles, type RoleSuggestInput } from './ai-role-ideas'
export { draftSiteProfile, manualInstructions, type DraftProfileInput, type ValidateDefinition } from './ai-site-profile'
export { planChannel, type PlanDraft, type PlanInput } from './ai-channel-plan'
export { proposeProfile, type ProfileProposal, type ProfileProposeInput } from './ai-account-profile'
