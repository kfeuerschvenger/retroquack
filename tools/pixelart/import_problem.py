"""The problem that stops an import, apart so that the importer and its drawing module can both raise it."""


class ImportProblem(Exception):
    """A layer or a piece that cannot be imported, with the reason."""
