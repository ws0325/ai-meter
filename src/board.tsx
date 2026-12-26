import { Fragment, type ReactNode } from 'react'
import layout from './dashboard.oui'
import { type GridPage, type slots } from './layout'

export function Board<T extends GridPage>({
  page,
  cells,
}: {
  page: T
  cells: Record<(typeof slots)[T][number], ReactNode>
}) {
  return (
    <>
      {layout.grids[page].map(({ layout, cells: keys }) => {
        const panels = keys.map((key) => (
          <Fragment key={key}>{cells[key as (typeof slots)[T][number]]}</Fragment>
        ))
        return layout === 'full' ? (
          panels
        ) : (
          <div key={keys[0]} className={'board-row ' + layout} data-row={keys[0]}>
            {panels}
          </div>
        )
      })}
    </>
  )
}
