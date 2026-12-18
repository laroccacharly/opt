import { Subscription } from "effect/ui"
import { Clock, Stream } from "effect"

import { AppMessage } from "./messages.ts"

const clockTicks = Stream.tick("1 second").pipe(
  Stream.mapEffect(() => Clock.currentTimeMillis),
  Stream.map((now) => AppMessage.Ticked({ now })),
)

export const subscriptions = () => [Subscription.make("clock", clockTicks)]
