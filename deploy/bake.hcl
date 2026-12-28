# `context`は実行したディレクトリからの相対パスであるため、リポジトリのルートで実行する。
# > docker buildx bake -f deploy/bake.hcl

# レジストリに配置する場合は、レジストリを含む名前（例: `registry.example.com/myapp`）にする。
variable "IMAGE_PREFIX" {
  default = "myapp"
}

variable "IMAGE_TAG" {
  default = ""
  validation {
    condition     = IMAGE_TAG != ""
    error_message = "IMAGE_TAGを指定してください。"
  }
}

group "default" {
  targets = ["app", "migrate", "db", "db-proxy", "lb"]
}

target "app" {
  context    = "."
  dockerfile = "deploy/app/Dockerfile"
  tags       = ["${IMAGE_PREFIX}/app:${IMAGE_TAG}"]
}

target "migrate" {
  context    = "."
  dockerfile = "deploy/migrate/Dockerfile"
  tags       = ["${IMAGE_PREFIX}/migrate:${IMAGE_TAG}"]
}

target "db" {
  context = "deploy/db"
  tags    = ["${IMAGE_PREFIX}/db:${IMAGE_TAG}"]
}

target "db-proxy" {
  context = "deploy/db-proxy"
  tags    = ["${IMAGE_PREFIX}/db-proxy:${IMAGE_TAG}"]
}

target "lb" {
  context = "deploy/lb"
  tags    = ["${IMAGE_PREFIX}/lb:${IMAGE_TAG}"]
}
