# Atlas Enterprise Explorer

Atlas helps architects trace dependencies and review proposed changes against agreed production architecture. This local prototype uses synthetic data and has no authentication.

With Docker Compose and just installed, run `just up`. Open [Explorer](http://localhost:8080) or use the port shown by `docker compose port web 80` if you set `PORT`. Run `just down` to stop Atlas and keep its data.

## Try one change

Open **Contracts → Orders Secrets Rotation → Dependencies**. Follow the proposed Kubernetes Workload Blueprint to Dynamic Secrets v2. It reduces the maximum secret lifetime from 24 hours to one hour. The configured lifetime may still be unknown. Open **Impact** to see what needs review. Preview leaves the current selection unchanged.

See the [architecture model](design/ATLAS_METAMODEL.md) and [agent instructions](AGENTS.md).

## License

Atlas source code is available under the [Zero-Clause BSD license (0BSD)](LICENSE).
Third-party dependencies and assets, including the [AWS architecture icons](web/public/icons/ATTRIBUTION.md), retain their own terms.
