// The AI video module: the API of `reels.*` (feature ai-video-reel-creation-from-script-to-finished).

import type { Core } from '../core'
import { ReelMaker } from './maker'
import { ReelsService } from './service'
import { ReelServices } from './services'
import { ReelStore } from './store'
import { ReelVisits } from './visits'
import { ReelVisuals } from './visuals'

export function register(core: Core): void {
  const store = new ReelStore(core)
  const services = new ReelServices(core)
  const visuals = new ReelVisuals(core, store)
  // The script is written by itself when the visit is over: the owner asked for a video, not for a visit.
  const visits: ReelVisits = new ReelVisits(core, store, (id) => void reels.write({ id }))
  const maker = new ReelMaker(core, store, services)
  const reels: ReelsService = new ReelsService(core, store, services, visuals, visits, maker)
  serve(core, { reels, services, visuals, visits, maker })
  reels.recover()
  core.onShutdown(() => reels.shutdown())
}

interface Parts {
  reels: ReelsService
  services: ReelServices
  visuals: ReelVisuals
  visits: ReelVisits
  maker: ReelMaker
}

/** Every method of `reels.*` and the part that answers it; a change of a video is answered with the whole video as the screen shows it. */
function serve(core: Core, { reels, services, visuals, visits, maker }: Parts): void {
  const view = (id: string): ReturnType<ReelsService['get']> => reels.get({ id })
  core.router.register({
    'reels.list': (args) => reels.list(args),
    'reels.get': (args) => reels.get(args),
    'reels.of': (args) => reels.of(args),
    'reels.create': (args) => reels.create(args),
    'reels.remove': (args) => reels.remove(args),
    'reels.update': (args) => reels.update(args),
    'reels.shape': (args) => reels.shape(args),
    'reels.visit.start': (args) => reels.visit(args),
    'reels.visit.signedIn': (args) => view(visits.answer(args.id, 'signIn', args.signedIn === true).id),
    'reels.visit.showWindow': (args) => visits.showWindow(args.id),
    'reels.visit.allow': (args) => view(visits.answer(args.id, 'permission', args.allow === true).id),
    'reels.visit.stop': (args) => view(visits.stop(args.id).id),
    'reels.visit.next': (args) => reels.next(args),
    'reels.visit.look': (args) => visits.look(args.id),
    'reels.stage': (args) => reels.stage(args),
    'reels.script.write': (args) => reels.write(args),
    'reels.script.stop': (args) => reels.stopScript(args),
    'reels.script.change': (args) => reels.change(args),
    'reels.script.save': (args) => reels.save(args),
    'reels.script.accept': (args) => reels.accept(args),
    'reels.visuals.update': ({ id, visualId, ...change }) => view(visuals.update(id, visualId, change).id),
    'reels.visuals.prepare': (args) => view(visuals.prepare(args.id).id),
    'reels.visuals.redraw': (args) => view(visuals.redraw(args.id, args.visualId, args.remark).id),
    'reels.visuals.approve': (args) => view(visuals.approve(args.id, args.visualId, args.approved === true).id),
    'reels.shot.remove': (args) => view(visits.removeShot(args.id, args.step).id),
    'reels.recording.cut': async (args) => view((await visits.cut(args.id, args.from, args.to)).id),
    'reels.recording.remove': (args) => view(visits.removeRecording(args.id).id),
    'reels.recording.approve': (args) => view(visits.approveRecording(args.id, args.approved === true).id),
    'reels.approve': (args) => reels.approve(args),
    'reels.estimate': (args) => maker.estimate(args.id, args.scope),
    'reels.make': (args) => view(maker.make(args.id, args.scope, args.key).id),
    'reels.assemble': (args) => view(maker.assemble(args.id).id),
    'reels.redoLocal': ({ id, sceneId, ...change }) => view(maker.redoLocal(id, sceneId, change).id),
    'reels.chooseTake': (args) => view(maker.chooseTake(args.id, args.sceneId, args.takeId).id),
    'reels.picture': (args) => reels.picture(args),
    'reels.read': (args) => reels.read(args),
    'reels.services': () => services.view(),
    'reels.services.choose': (args) => services.choose(args),
    'reels.services.setKey': (args) => services.setKey(args),
    'reels.services.removeKey': (args) => services.removeKey(args),
    'reels.services.check': (args) => services.check(args),
    'reels.voice.sample': (args) => reels.sample(args)
  })
}
