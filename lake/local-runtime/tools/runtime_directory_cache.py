"""Opt-in on-disk metadata for the private, loopback-only lake candidate."""
import hashlib
import json
import os
from pathlib import Path
import re
import stat
from tempfile import NamedTemporaryFile


class DirectoryCache:
    SCHEMA = 1
    LIMIT = 16 * 1024 * 1024

    def __init__(self, folder, vault):
        self.folder = folder.absolute()
        path_digest = hashlib.sha256(os.fsencode(vault)).hexdigest()
        info = vault.stat()
        self.binding = [path_digest, info.st_dev, info.st_ino]
        self.filename = self.folder / (path_digest + ".json")
        if self.folder.resolve().is_relative_to(vault):
            raise ValueError("Directory cache must not write into the vault")

    @staticmethod
    def encode(value):
        return json.dumps(value, sort_keys=True, ensure_ascii=True, separators=(",", ":")).encode()

    def private_folder(self, *, create=False):
        if create:
            self.folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        info = self.folder.lstat()
        if (not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid()
                or info.st_mode & 0o077):
            raise PermissionError("Directory cache must be owned and private")

    def load(self):
        try:
            self.private_folder()
            descriptor = os.open(self.filename, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            with os.fdopen(descriptor, "rb") as file:
                info = os.fstat(file.fileno())
                if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                        or info.st_mode & 0o077 or info.st_size > self.LIMIT):
                    return None
                envelope = json.loads(file.read(self.LIMIT + 1))
            payload = envelope["payload"]
            if (payload["schema"] != self.SCHEMA or payload["binding"] != self.binding
                    or hashlib.sha256(self.encode(payload)).hexdigest() != envelope["sha256"]):
                return None
            catalog, fingerprints, identities = (payload[k] for k in ("catalog", "fingerprints", "identities"))
            revision = catalog["snapshot"]["revision"]
            if (catalog["version"] != 1 or catalog["hierarchy"]["status"] != "active"
                    or not re.fullmatch(r"[a-f0-9]{32}", revision)
                    or not isinstance(fingerprints, dict) or not isinstance(identities, dict)
                    or not all(isinstance(catalog[key], list)
                               for key in ("pages", "directories", "domains", "subjects", "solitary"))
                    or not all(isinstance(k, str) and isinstance(v, str) for k, v in identities.items())):
                return None
            for page in catalog["pages"]:
                path = Path(page["path"])
                if (path.is_absolute() or ".." in path.parts or path.suffix.lower() != ".md"
                        or not re.fullmatch(r"[a-f0-9]{64}", fingerprints.get(page["path"], ""))
                        or not re.fullmatch(r"material-[a-f0-9]{20}", page["materialId"])):
                    return None
            return revision, catalog, fingerprints, identities
        except (OSError, ValueError, TypeError, KeyError, AttributeError, RecursionError):
            return None

    def save(self, generation, identities):
        payload = {"schema": self.SCHEMA, "binding": self.binding, "catalog": generation.catalog,
                   "fingerprints": generation.fingerprints, "identities": identities}
        body = self.encode({"payload": payload, "sha256": hashlib.sha256(self.encode(payload)).hexdigest()})
        if len(body) > self.LIMIT:
            return
        temporary = None
        try:
            self.private_folder(create=True)
            with NamedTemporaryFile(dir=self.folder, prefix=".directory-", delete=False) as file:
                temporary = Path(file.name)
                file.write(body)
                file.flush()
                os.fsync(file.fileno())
            os.replace(temporary, self.filename)
            temporary = None
        except OSError:
            # Cache failure must not turn a valid current directory into an error.
            return
        finally:
            if temporary is not None:
                try:
                    temporary.unlink(missing_ok=True)
                except OSError:
                    pass
