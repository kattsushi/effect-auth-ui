export interface OrganizationFilterProps<Msg> {
  readonly id: string
  readonly label: string
  readonly value: string
  readonly items: ReadonlyArray<{ readonly value: string; readonly label: string }>
  readonly disabled: boolean
  readonly open: boolean
  readonly setOpen: (open: boolean) => Msg
  readonly pick: (value: string) => Msg
}
