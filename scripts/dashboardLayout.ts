// Only called on the checked-in .oui file during a build. No parser,
// model, accounts or telemetry are included in the shipped Dashboard.
import { createLibrary, createParser, defineComponent } from '@openuidev/lang-core'
import { z } from 'zod'
import { primary, slots, type DashboardLayout, type GridPage } from '../src/layout.ts'

const rowProps = z.object({
  layout: z.enum(['full', 'equal', 'wide']),
  cells: z.array(z.string()).min(1).max(2),
})
const Row = defineComponent({
  name: 'Row',
  description: 'One full-width panel, two equal columns or a wide left column.',
  props: rowProps,
  component: 'Row',
})
const Page = defineComponent({
  name: 'Page',
  description: 'A destination with an optional grid of local panels.',
  props: z.object({ id: z.enum(primary), rows: z.array(Row.ref).optional() }),
  component: 'Page',
})
const Section = defineComponent({
  name: 'Section',
  description: 'One group of related destinations.',
  props: z.object({ title: z.string(), pages: z.array(Page.ref) }),
  component: 'Section',
})
const Dashboard = defineComponent({
  name: 'Dashboard',
  description: 'The dashboard sidebar and page layouts.',
  props: z.object({ sections: z.array(Section.ref) }),
  component: 'Dashboard',
})
const library = createLibrary({
  id: 'argus-local',
  root: 'Dashboard',
  components: [Dashboard, Section, Page, Row],
})
const element = <T extends z.ZodType>(name: string, props: T) =>
  z.object({
    typeName: z.literal(name),
    props,
    partial: z.literal(false),
    hasDynamicProps: z.literal(false),
  })
const page = element(
  'Page',
  z.object({ id: z.enum(primary), rows: z.array(element('Row', rowProps)).optional() }),
)
const section = element(
  'Section',
  z.object({ title: z.string().trim().min(1), pages: z.array(page).min(1).max(4) }),
)
const board = element('Dashboard', z.object({ sections: z.array(section).min(1) }))

function checkSet(label: string, items: string[], expected: readonly string[]) {
  if (items.length !== expected.length || expected.some((name) => !items.includes(name)))
    throw new Error('Duplicate, missing or unknown ' + label + ' in dashboard.oui')
}
export function compileLayout(source: string): DashboardLayout {
  const { root, meta } = createParser(library.toJSONSchema(), 'Dashboard').parse(source)
  if (!root || meta.incomplete || meta.unresolved.length || meta.orphaned.length || meta.errors.length)
    throw new Error('Invalid dashboard.oui ' + JSON.stringify(meta))
  const sections = board.parse(root).props.sections
  const grids = {} as DashboardLayout['grids']
  const groups = sections.map(({ props: { title, pages } }) => ({
    title,
    items: pages.map(({ props: { id, rows } }) => {
      if (Object.hasOwn(slots, id)) {
        const key = id as GridPage
        const cells = (rows ?? []).map((r) => r.props)
        checkSet(
          key + ' panels',
          cells.flatMap((r) => r.cells),
          slots[key],
        )
        for (const row of cells)
          if (row.cells.length !== (row.layout === 'full' ? 1 : 2))
            throw new Error('Wrong column count on ' + key)
        grids[key] = cells
      } else if (rows) throw new Error('Unexpected grid on ' + id)
      return id
    }),
  }))
  checkSet(
    'pages',
    groups.flatMap((g) => g.items),
    primary,
  )
  if (new Set(groups.map((g) => g.title)).size !== groups.length) throw new Error('Duplicate section')
  return { groups, grids }
}
