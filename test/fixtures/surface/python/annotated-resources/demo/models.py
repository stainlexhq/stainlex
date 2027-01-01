class Author:
    name: str

    def initials(self) -> str:
        return self.name[:1]


class Message:
    author: Author
