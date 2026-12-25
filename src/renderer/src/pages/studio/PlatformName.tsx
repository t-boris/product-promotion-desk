import { platformName } from './studio-view'

/** The name of a platform. One the application has no name for is shown by its key: data, not a word to translate. */
export function PlatformName({ platform, knownPlatforms, className }: { platform: string; knownPlatforms: readonly { platform: string; label: string }[]; className?: string }) {
  return (
    <span className={className} data-no-i18n={knownPlatforms.some((known) => known.platform === platform) ? undefined : true}>
      {platformName(platform, knownPlatforms)}
    </span>
  )
}
