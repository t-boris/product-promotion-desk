import { useState } from 'react'
import type { CloudView } from '../../../../shared/cloud'
import { useQuery } from '../../hooks'
import { Button } from '../../ui'
import { CloudSignInForm } from './CloudSignInForm'
import './cloud.css'

/**
 * On a computer with no product yet (a fresh one): the way to the work kept in the cloud copy, beside "Add your first product". The press
 * opens the sign-in form in place; after the sign-in the core decides where the work is, and the window becomes the screen that offers to
 * move it here. Shown only while this computer is not signed in, and only when this build has the cloud copy.
 */
export function CloudFirstRun() {
  const cloud = useQuery('cloud.state', undefined, ['cloud'])
  return <CloudFirstRunLine view={cloud.data} />
}

export function CloudFirstRunLine({ view, initiallyOpen = false }: { view: CloudView | undefined; initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(initiallyOpen)
  if (!view?.available || view.signedIn) return null
  return (
    <div className="cloud-first-run" data-testid="cloud-first-run">
      <div className="row cloud-first-run-line">
        <span className="muted">Already use Promotion Desk on another computer?</span>
        {!open && (
          <Button variant="quiet" onClick={() => setOpen(true)} data-testid="cloud-first-run-open">
            Sign in to your cloud copy
          </Button>
        )}
      </div>
      {open && <CloudSignInForm mode="signIn" />}
    </div>
  )
}
